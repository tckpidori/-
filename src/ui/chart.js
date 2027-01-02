// Морская карта — главный экран путешествия: пергамент, порты, чужие эскадры, находки, курс флота и плашки состояния.
import { $, esc, num, vibrate } from './dom.js';
import { icon } from './icons.js';
import { MapArt } from './mapdraw.js';
import { flag, sut, dec, mil } from './widgets.js';
import { NATIONS } from '../data/nations.js';
import { GOODS } from '../data/goods.js';
import { KIND_NAMES, SVC_NAMES } from '../data/ports.js';
import { WORLD_HALF } from '../sim/world.js';
import { windKnots } from '../sim/waves.js';
import { CRUISE } from '../sim/seamap.js';
import { clamp, clamp01, dist } from '../core/math.js';

const INK = '#33210f', RED = '#9c2f18', GOLD = '#f4c04a';
const TIME = (h) => (h < 5 ? 'ночь' : h < 11 ? 'утро' : h < 17 ? 'день' : h < 22 ? 'вечер' : 'ночь');

export class SeaChart {
  constructor(canvas, root, ui) {
    Object.assign(this, { cv: canvas, c: canvas.getContext('2d'), root, ui, g: ui.game, art: ui.art });
    this.k = 0; this.cx = 0; this.cz = 0; this.sel = null; this.tapT = -1e9; this.back = false; this.follow = true; this.snap = true; this.paused = false; this.rate = 1;
    this.t = 0; this.pulse = 0; this.idle = 0; this.cache = {}; this.maskDirty = true; this.dirty = true; this.titles = new WeakMap();
    root.innerHTML = `
      <button id="mtop" class="plate" data-m="cabin" aria-label="Каюта капитана"><b class="dt"></b><span class="row"><span class="au">${icon('coin')}<em></em></span><span class="fd">${icon('bread')}<em></em></span><span class="mo">${icon('heart')}<em></em></span></span></button>
      <button id="mfleet" class="plate" data-m="fleet" aria-label="Эскадра"></button>
      <button id="mgoal" class="plate" data-m="goal" aria-label="Показать цель на карте">${icon('flag')}<span><b></b><small></small></span></button>
      <div id="mwind" class="plate" aria-hidden="true"><canvas width="112" height="112"></canvas><span></span></div>
      <div id="mside"><button class="x" data-m="journal" aria-label="Журнал">${icon('scroll')}</button><button class="x" data-m="me" aria-label="К эскадре">${icon('target')}</button><button class="x zb" data-m="zin" aria-label="Ближе">${icon('plus')}</button><button class="x zb" data-m="zout" aria-label="Дальше">${icon('minus')}</button></div>
      <div id="mlow"><div id="mcard" class="plate" hidden></div>
        <div id="mbar" class="plate"><div class="st"><b></b><small></small></div><button class="mb" data-m="pause" aria-label="Пауза"></button><button class="mb" data-m="wait" aria-label="Ждать на месте">${icon('hourglass')}</button><button class="mb rt" data-m="rate" aria-label="Скорость времени"></button></div></div>`;
    this.q = {}; for (const id of ['mtop', 'mfleet', 'mgoal', 'mwind', 'mside', 'mcard', 'mbar']) this.q[id] = $('#' + id, root);
    this.wind = $('canvas', this.q.mwind).getContext('2d');
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-m]'); if (!b || b.disabled) return;
      // Тап по карте открывает карточку прямо под пальцем, и тот же тап долетает до её кнопок: первое мгновение карточка глуха
      if (performance.now() - this.tapT < 350 && b.closest('#mcard')) return;
      ui.audio.unlock(); ui.audio.ui('click'); this.act(b.dataset.m);
    });
    this.#input(); this.#events(); this.resize();
  }
  set(k, v, fn) { if (this.cache[k] !== v) { this.cache[k] = v; fn(v); } }
  P(x, z) { return [this.w / 2 + (x - this.cx) * this.k, this.h / 2 + (z - this.cz) * this.k]; }
  U(sx, sy) { return [this.cx + (sx - this.w / 2) / this.k, this.cz + (sy - this.h / 2) / this.k]; }
  resize() {
    const w = (this.w = innerWidth), h = (this.h = innerHeight), d = (this.d = Math.min(2, devicePixelRatio || 1));
    this.cv.width = Math.round(w * d); this.cv.height = Math.round(h * d);
    this.kmin = Math.min(w, h) / (WORLD_HALF * 2.15);
    if (!this.k) this.k = clamp(Math.min(w, h) / 950, 0.3, 0.62);
    this.k = clamp(this.k, this.kmin, 1.3); this.dirty = true;
  }
  center() { this.follow = true; this.back = false; this.snap = true; this.dirty = true; this.wantFit = true; }
  // Карту не утащить за край мира; на самом мелком масштабе архипелаг стоит по центру экрана
  bound() {
    const pad = 12 + 120 * clamp01((this.k - this.kmin) / this.kmin), lim = (v) => Math.max(0, WORLD_HALF - (v / 2 - pad) / this.k), lx = lim(this.w), lz = lim(this.h);
    this.cx = clamp(this.cx, -lx, lx); this.cz = clamp(this.cz, -lz, lz);
  }
  // Показать сразу несколько точек в свободной от плашек части экрана
  fit(pts) {
    const r = (id) => { const e = id === 'tut' ? this.ui.tutEl : $('#' + id, this.root); return e && !e.hidden ? e.getBoundingClientRect() : null; };
    const tut = r('tut'), low = r('mlow'), top = Math.max(70, tut ? tut.bottom + 14 : 0), bot = low ? this.h - low.top + 14 : 80, side = 64;
    const xs = pts.map((q) => q[0]), zs = pts.map((q) => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const fw = Math.max(80, this.w - side * 2), fh = Math.max(80, this.h - top - bot);
    this.k = clamp(Math.min(fw / Math.max(60, x1 - x0), fh / Math.max(60, z1 - z0)) * 0.72, this.kmin, 0.62);
    this.cx = (x0 + x1) / 2; this.cz = (z0 + z1) / 2 - (top - bot) / (2 * this.k); this.follow = false; this.dirty = true;
  }

  // ————— Ввод: палец тянет карту, щипок масштабирует, тап выбирает —————
  #input() {
    const cv = this.cv, pts = new Map(); let pin = 0, moved = 0, t0 = 0;
    cv.addEventListener('pointerdown', (e) => {
      try { cv.setPointerCapture(e.pointerId); } catch { /* указатель уже отпущен */ }
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) { moved = 0; t0 = performance.now(); } else { const [a, b] = [...pts.values()]; pin = Math.hypot(a[0] - b[0], a[1] - b[1]); moved = 99; }
      this.ui.audio.unlock();
    });
    cv.addEventListener('pointermove', (e) => {
      const o = pts.get(e.pointerId); if (!o) return;
      if (pts.size === 1) { const dx = e.clientX - o[0], dy = e.clientY - o[1]; moved += Math.abs(dx) + Math.abs(dy); if (moved > 8) { this.cx -= dx / this.k; this.cz -= dy / this.k; this.follow = false; this.slide = null; this.back = false; } }
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pin) this.zoomAt(d / pin, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pin = d; }
      this.dirty = true;
    });
    const up = (tap) => (e) => { if (!pts.delete(e.pointerId)) return; if (pts.size < 2) pin = 0; if (tap && moved <= 8 && performance.now() - t0 < 700) this.tap(e.clientX, e.clientY); };
    cv.addEventListener('pointerup', up(true)); cv.addEventListener('pointercancel', up(false));
    cv.addEventListener('wheel', (e) => this.zoomAt(1 - clamp(e.deltaY, -300, 300) * 0.0014, e.clientX, e.clientY), { passive: true });
    addEventListener('keydown', (e) => {
      const g = this.g;
      if (!g.ready || g.mode !== 'map' || this.ui.stack.length || this.root.hidden || /INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
      if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) this.act('pause'); }
      else if (e.repeat) return;
      else if (/^Digit[1-3]$/.test(e.code)) { this.rate = [1, 2, 4][+e.code[5] - 1]; this.slow(); }
      else if (e.code === 'KeyC' || e.code === 'Home') this.center();
      else if (e.code === 'KeyW') this.act('wait'); else if (e.code === 'KeyJ') this.act('journal');
      else if (e.code === 'Equal' || e.code === 'NumpadAdd') this.act('zin'); else if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.act('zout');
      else if (e.code === 'Enter' || e.code === 'KeyE') { const b = $('#mcard .btn:not(.alt)', this.root); if (b) b.click(); }
    });
  }
  zoomAt(f, sx = this.w / 2, sy = this.h / 2) {
    const k0 = this.k, k1 = clamp(k0 * f, this.kmin, 1.3); if (k1 === k0) return;
    const [wx, wz] = this.U(sx, sy); this.k = k1;
    if (!this.follow) { this.cx = wx - (sx - this.w / 2) / k1; this.cz = wz - (sy - this.h / 2) / k1; }
    this.bound(); this.dirty = true;
  }
  tap(sx, sy) {
    const g = this.g, m = g.map, f = m.fleet, p = g.profile, [x, z] = this.U(sx, sy), R = 26 / this.k; let best = null, bd = R;
    const near = (px, pz, o, k = 1) => { const d = dist(px, pz, x, z) * k; if (d < bd) { bd = d; best = o; } };
    for (const t of m.tokens) if (m.visible(t)) near(t.x, t.z, { type: 'token', ref: t });
    for (const q of g.world.ports) if (p.known[q.id]) { near(q.shoreX, q.shoreZ, { type: 'port', ref: q }, 0.8); near(q.dockX, q.dockZ, { type: 'port', ref: q }); }
    for (const q of m.pois) if (this.#seen(q)) near(q.x, q.z, { type: 'poi', ref: q });
    for (const q of p.maps) near(q.x, q.z, { type: 'dig', ref: q });
    near(f.x, f.z, { type: 'fleet' }, 1.3);
    if (!best && g.world.navOk(x, z)) best = { type: 'point', x, z };
    this.tapT = performance.now(); this.select(best); if (best) { this.ui.audio.ui('tick'); vibrate(6); }
  }
  #seen(q) { const f = this.g.map.fleet; return q.known || dist(q.x, q.z, f.x, f.z) < this.g.map.sight(); }
  selPos() { const s = this.sel, f = this.g.map.fleet; return s.type === 'port' ? [s.ref.dockX, s.ref.dockZ] : s.type === 'fleet' ? [f.x, f.z] : s.ref ? [s.ref.x, s.ref.z] : [s.x, s.z]; }
  select(s) { this.sel = s; if (s) this.#eta(); this.card(); this.#reveal(); this.dirty = true; }
  // Карточка не должна закрывать то, о чём рассказывает: если выбранное оказалось под ней, карта плавно съезжает
  #reveal() {
    const s = this.sel, e = this.q.mcard; this.slide = null;
    // Карточку закрыли или приказ отдан: если до сдвига карта шла за эскадрой, она к ней возвращается
    if (!s) { if (this.back) this.follow = true; this.back = false; return; }
    if (e.hidden || s.type === 'fleet') return;
    const r = e.getBoundingClientRect(), pos = s.type === 'port' ? [s.ref.shoreX, s.ref.shoreZ] : this.selPos(), [px, py] = this.P(pos[0], pos[1]), m = 40;
    if (!r.width || px < r.left - m || px > r.right + m || py < r.top - m || py > r.bottom + m) return;
    // Куда ближе вытолкнуть: вбок от карточки (она сбоку на широком экране) или вверх (она снизу на узком)
    const side = r.right + m + 30 - px, up = py - (r.top - m), wide = this.w - r.right > 190; // сбоку запас больше: под меткой ещё подпись
    const dx = wide && (side <= up || r.top < 170) ? side : 0, dy = dx ? 0 : -up;
    this.back ||= this.follow; this.follow = false; this.slide = { cx: this.cx - dx / this.k, cz: this.cz - dy / this.k };
  }
  #eta() { const s = this.sel, [x, z] = this.selPos(); s.eta = s.type === 'fleet' || this.g.docked ? null : this.g.map.eta(x, z); s.etaT = 2.5; }

  // ————— Карточка выбранного —————
  card() {
    const g = this.g, m = g.map, f = m.fleet, s = this.sel, e = this.q.mcard, tut = g.quests.tut;
    e.hidden = !s; if (!s) return;
    const x = `<button class="x sx" data-m="x" aria-label="Снять выбор">${icon('close')}</button>`;
    const way = s.eta ? `${mil(s.eta.dist)} · ${sut(s.eta.days)}` : s.type === 'fleet' ? '' : 'пути нет';
    // Дальний переход: предупреждаем, если провизии не хватит до места
    const fd = g.crew.foodDays(), thin = s.eta && s.eta.days > fd + 0.3 ? `<span class="bad">Провизии на ${Math.floor(fd)} дн., а идти ${sut(s.eta.days)}: запаситесь, иначе голод</span>` : '';
    const go = (label, ic = 'helm', cls = '') => `<button class="btn ${cls} ${s.eta ? '' : 'no'} ${tut && tut.step === 'course' ? 'hl' : ''}" data-m="go">${icon(ic)}${label}${s.eta ? ` · ${sut(s.eta.days)}` : ''}</button>`;
    let h = '';
    if (s.type === 'port') {
      const p = s.ref, st = g.portStatus(p), eco = g.eco.ports[p.id], here = f.at === p.id || dist(f.x, f.z, p.dockX, p.dockZ) < 6;
      const state = { hostile: '<span class="bad">враждебен</span>', raid: '<span class="au">форт подавлен</span>', closed: `<span class="bad">закрыт ещё ${Math.max(1, Math.round(eco.closed - g.now))} дн.</span>` }[st];
      const svc = [p.yard ? `верфь до ${p.yard}-го класса` : '', p.shop ? `мастерская ${p.shop}-го уровня` : '', ...(p.svc || []).filter((k) => eco.seen || (k !== 'fence' && k !== 'black')).map((k) => SVC_NAMES[k].toLowerCase()), p.own ? (p.own && g.profile.factories[p.id] ? 'ваша фактория' : 'можно открыть факторию') : ''].filter(Boolean);
      const price = (k) => (eco.seen && eco.seen.sell && eco.seen.sell[k] ? ` ${eco.seen.sell[k]}` : '');
      h = `<div class="rowx">${flag(p.nation)}<div class="grow"><b class="ttl">${p.name}</b><small>${KIND_NAMES[p.kind]} · ${NATIONS[p.nation].name}${state ? ` · ${state}` : ''}</small></div>${x}</div>
        <p class="sub">${p.prod.length ? `<span class="good">Дёшево:</span> ${p.prod.map((k) => GOODS[k].name.toLowerCase()).join(', ')}<br>` : ''}${p.need.length ? `<span class="au">В цене:</span> ${p.need.map((k) => GOODS[k].name.toLowerCase() + price(k)).join(', ')}` : ''}${svc.length ? `<br>${svc.join(' · ')}` : ''}${thin && !here ? `<br>${thin}` : ''}</p>
        <div class="btns">${here ? `<button class="btn ${tut ? 'hl' : ''}" data-m="enter">${icon(st === 'open' ? 'anchor' : st === 'raid' ? 'chest' : 'flag')}${st === 'open' ? 'Войти в порт' : st === 'raid' ? 'Высадиться' : 'К воротам порта'}</button>${st === 'open' && g.siegeTarget(p) ? `<button class="btn red" data-m="siege">${icon('flag')}Штурмовать форт</button>` : ''}` : go('Курс')}</div>`;
    } else if (s.type === 'token') {
      const t = s.ref, d = m.describe(t), foe = m.stance(t) === 'foe', chase = f.dest && f.dest.kind === 'token' && f.dest.id === t.id, mine = m.knots() || m.fleetSpeed(Math.atan2(t.x - f.x, t.z - f.z)) / CRUISE;
      h = `<div class="rowx">${flag(t.nation)}<div class="grow"><b class="ttl">${esc(d.title)}</b><small>${esc(d.ships)}</small></div>${x}</div>
        <p class="sub"><span class="${d.ratio > 1.25 ? 'bad' : d.ratio < 0.8 ? 'good' : 'au'}">${d.power}</span>${d.doing ? ` · ${d.doing}` : ''}<br>Ход ${dec(d.speed)} уз${d.speed > mine * 1.03 ? ', быстрее вас' : d.speed < mine * 0.97 ? ', медленнее вас' : ''} · ${foe ? '<span class="bad">нападёт при встрече</span>' : 'не враждебны'}</p>
        <div class="btns">${chase ? `<button class="btn alt" data-m="stop">${icon('close')}Прекратить погоню</button>` : `<button class="btn ${foe ? 'red' : ''}" data-m="go">${icon(foe ? 'sabre' : 'helm')}${foe ? 'Атаковать' : 'Подойти'}</button>`}</div>`;
    } else if (s.type === 'poi') {
      h = `<div class="rowx"><span class="ic">${icon('eye')}</span><div class="grow"><b class="ttl">Что-то на волнах</b><small>${way}</small></div>${x}</div><p class="sub">Отсюда не разобрать. Марсовый клянётся, что там не просто чайки.</p><div class="btns">${go('Подойти')}</div>`;
    } else if (s.type === 'dig') {
      const here = g.diggable() === s.ref;
      h = `<div class="rowx"><span class="ic">${icon('spade')}</span><div class="grow"><b class="ttl">Клад под крестиком</b><small>${here ? 'Мы на месте' : way}</small></div>${x}</div>${thin && !here ? `<p class="sub">${thin}</p>` : ''}<div class="btns">${here ? `<button class="btn" data-m="dig">${icon('spade')}Копать</button>` : go('Курс')}</div>`;
    } else if (s.type === 'fleet') {
      const n = g.squad.length, cr = g.crew;
      h = `<div class="rowx">${flag(g.profile.nation)}<div class="grow"><b class="ttl">${n > 1 ? `Ваша эскадра: ${n}` : `«${esc(g.player.name)}»`}</b><small>${g.squad.map((q) => q.cls.name).join(', ')}</small></div>${x}</div>
        <p class="sub">Команда ${cr.men}, ${cr.moraleName()} · провизии на ${Math.floor(cr.foodDays())} дн. · жалованье ${num(cr.wages())} в сутки<br>Обзор ${mil(m.sight())}${g.env.fog > 0.3 ? ', туман' : ''}</p>
        <div class="btns"><button class="btn alt" data-m="cabin">${icon('ship')}Каюта</button>${f.at ? `<button class="btn" data-m="port">${icon('anchor')}В порт</button>` : `<button class="btn ${m.waiting ? '' : 'alt'}" data-m="wait">${icon('hourglass')}${m.waiting ? 'Сняться с дрейфа' : 'Лечь в дрейф'}</button>`}</div>`;
    } else h = `<div class="rowx"><span class="ic">${icon('compass')}</span><div class="grow"><b class="ttl">Точка в море</b><small>${way}</small></div>${x}</div><div class="btns">${go('Идти сюда')}</div>`;
    e.innerHTML = h;
  }
  act(a) {
    const g = this.g, m = g.map, f = m.fleet, s = this.sel, ui = this.ui;
    if (a === 'cabin') ui.open('cabin'); else if (a === 'journal') ui.open('cabin', { tab: 'journal' }); else if (a === 'fleet') ui.open('cabin', { tab: 'crew' });
    else if (a === 'me') this.center(); else if (a === 'zin') this.zoomAt(1.4); else if (a === 'zout') this.zoomAt(1 / 1.4); else if (a === 'x') this.select(null);
    else if (a === 'pause') { if (m.moving) this.paused = !this.paused; else ui.toast('Время идёт, только пока флот в пути. Выберите цель на карте'); }
    else if (a === 'rate') this.rate = this.rate >= 4 ? 1 : this.rate * 2;
    else if (a === 'wait') { m.wait(); this.paused = false; if (m.waiting) ui.toast('Легли в дрейф: время идёт, флот стоит'); if (s && s.type === 'fleet') this.card(); }
    else if (a === 'stop') { m.stop(); this.card(); }
    else if (a === 'goal') this.showGoal();
    else if (a === 'enter' && s) { const p = s.ref; this.select(null); g.arriveAt(p); }
    else if (a === 'siege' && s) { const p = s.ref; this.select(null); ui.siege(p); }
    else if (a === 'port') { const p = g.world.portById[f.at]; this.select(null); if (p) g.arriveAt(p); }
    else if (a === 'dig' && s) { const q = s.ref; this.select(null); ui.dig(q); }
    else if (a === 'go' && s) {
      if (!s.eta && s.type !== 'token') return ui.toast('Туда не пройти', 'bad');
      const r = s.ref, ok = s.type === 'port' ? m.courseToPort(r) : s.type === 'token' ? m.pursue(r) : s.type === 'poi' ? m.setCourse(r.x, r.z, { kind: 'poi', id: r.id, x: r.x, z: r.z }) : s.type === 'dig' ? m.setCourse(r.x, r.z, { kind: 'dig', x: r.x, z: r.z }) : m.setCourse(s.x, s.z);
      if (ok) { this.paused = false; this.select(null); if (dist(f.x, f.z, this.cx, this.cz) * this.k < Math.min(this.w, this.h) * 0.45) this.follow = true; }
      else if (s.type === 'token') ui.toast('К ним не подойти', 'bad');
    }
    this.slow(); this.dirty = true;
  }
  // Показать на карте то, к чему ведёт отслеживаемое задание
  showGoal() {
    const g = this.g, mk = g.quests.marker(); if (!mk) return this.ui.open('cabin', { tab: 'journal' });
    this.follow = false; this.back = false; this.cx = mk.x; this.cz = mk.z;
    const t = mk.token != null && g.map.token(mk.token);
    this.select(mk.port ? { type: 'port', ref: g.world.portById[mk.port] } : t && g.map.visible(t) ? { type: 'token', ref: t } : g.world.navOk(mk.x, mk.z) ? { type: 'point', x: mk.x, z: mk.z } : null);
  }

  #events() {
    const g = this.g, on = (e, f) => g.on(e, f), dirty = () => { this.dirty = true; };
    for (const e of ['course', 'discover', 'owner', 'newDay', 'quest', 'story', 'map', 'raid', 'factory', 'tutorial', 'squad']) on(e, dirty);
    on('explored', () => { this.maskDirty = true; this.dirty = true; });
    on('tokenGone', (t) => { if (this.sel && this.sel.ref === t) this.select(null); });
    for (const e of ['start', 'leavePort', 'battleEnd', 'defeat']) on(e, () => { this.center(); this.select(null); this.maskDirty = true; this.cache = {}; });
    on('start', () => { this.paused = false; this.rate = 1; });
    on('encounter', () => { this.select(null); });
    on('seaEvent', () => { this.select(null); });
    on('spotted', dirty);
    on('tutorial', (t) => { if (t && t.step === 'course') this.center(); });
  }

  // ————— Покадрово —————
  frame(dt) {
    const g = this.g, m = g.map, f = m.fleet;
    m.rate = this.paused ? 0 : this.rate; this.pulse += dt;
    if (this.wantFit) { this.wantFit = false; const t = g.quests.tut; if (t && t.step === 'course' && !f.dest) { const h = g.world.portById[g.profile.home]; this.fit([[f.x, f.z], [h.dockX, h.dockZ]]); } }
    if (this.follow) { const r = this.snap ? 1 : 1 - Math.exp(-5 * dt); this.cx += (f.x - this.cx) * r; this.cz += (f.z - this.cz) * r; this.snap = false; this.slide = null; }
    else if (this.slide) {
      // У края мира карта упирается и до цели не доедет: сдвиг длится не дольше секунды, чтобы не перерисовывать карту вечно
      const q = this.slide, r = 1 - Math.exp(-9 * dt); this.cx += (q.cx - this.cx) * r; this.cz += (q.cz - this.cz) * r; this.dirty = true; q.t = (q.t || 0) + dt;
      if (q.t > 1 || Math.hypot(q.cx - this.cx, q.cz - this.cz) * this.k < 0.6) this.slide = null;
    }
    this.bound();
    this.t -= dt; if (this.t <= 0) { this.t = 0.2; this.slow(); }
    const live = m.moving || this.dirty || this.sel || g.quests.tut;
    if (!live && (this.idle += dt) < 0.25) return;
    this.idle = 0; this.dirty = false; this.draw();
  }
  slow() {
    const g = this.g, m = g.map, f = m.fleet, p = g.profile, q = this.q, e = g.env, cr = g.crew, s = this.sel; if (!g.ready || !g.player) return;
    this.set('dt', `День ${g.day} · ${TIME(e.hour)}`, (v) => { $('.dt', q.mtop).textContent = v; });
    this.set('gd', num(p.gold), (v) => { $('.au em', q.mtop).textContent = v; });
    const fd = cr.foodDays(); this.set('fd', `${fd >= 99 ? '—' : Math.floor(fd)} дн.|${fd < 3 ? 'bad' : ''}`, (v) => { const [a, b] = v.split('|'), x = $('.fd', q.mtop); $('em', x).textContent = a; x.className = 'fd ' + b; });
    this.set('mo', `${cr.moraleName()}|${p.morale < 35 ? 'bad' : p.morale >= 80 ? 'good' : ''}`, (v) => { const [a, b] = v.split('|'), x = $('.mo', q.mtop); $('em', x).textContent = a; x.className = 'mo ' + b; });
    this.set('fl', g.squad.map((x) => `${Math.round((x.hull / x.stats.hull) * 20)}:${Math.round((x.sails / x.stats.sails) * 10)}`).join('|') + cr.men, () => { q.mfleet.innerHTML = g.squad.map((x) => { const hp = x.hull / x.stats.hull; return `<i class="sh"><u style="width:${Math.round(hp * 100)}%;background:${hp < 0.3 ? 'var(--red)' : hp < 0.6 ? 'var(--gold)' : 'var(--green)'}"></u><s style="width:${Math.round((x.sails / x.stats.sails) * 100)}%"></s></i>`; }).join('') + `<span>${icon('crew')}${cr.men}</span>`; });
    this.set('tw', q.mtop.offsetWidth, (v) => document.body.style.setProperty('--mtw', `${v}px`));
    const info = g.quests.trackedInfo(), mk = info && g.quests.marker();
    this.set('gv', !!info && !g.quests.tut, (v) => { q.mgoal.hidden = !v; });
    if (info) { this.set('g1', info.title, (v) => { $('b', q.mgoal).textContent = v; }); this.set('g2', [info.sub, mk ? mil(dist(f.x, f.z, mk.x, mk.z)) : ''].filter(Boolean).join(' · '), (v) => { $('small', q.mgoal).textContent = v; }); }
    // Строка состояния
    const d = f.dest; let a, b;
    if (this.paused && m.moving) { a = 'Пауза'; b = 'Время остановлено'; }
    else if (d && f.path) {
      const t = d.kind === 'token' && m.token(d.id); let len = 0, px = f.x, pz = f.z;
      for (let i = f.pi; i < f.path.length; i++) { len += dist(px, pz, f.path[i].x, f.path[i].z); px = f.path[i].x; pz = f.path[i].z; }
      a = d.kind === 'port' ? g.world.portById[d.id].name : t ? `Погоня: ${this.#title(t)}` : d.kind === 'poi' ? 'К находке' : d.kind === 'dig' ? 'К кладу' : 'По курсу';
      b = `${dec(m.knots())} уз · ${d.kind === 'token' ? mil(len) : `ещё ${sut(len / Math.max(1, f.speed || m.fleetSpeed()))}`}`;
    } else if (m.waiting) { a = 'В дрейфе'; b = 'Время идёт, флот стоит'; }
    else { const at = f.at && g.world.portById[f.at]; a = at ? `У причала: ${at.name}` : 'Якорь отдан'; b = 'Выберите цель на карте'; }
    this.set('s1', a, (v) => { $('.st b', q.mbar).textContent = v; }); this.set('s2', b, (v) => { $('.st small', q.mbar).textContent = v; });
    this.set('pz', `${this.paused}|${m.moving}`, () => { const x = $('[data-m=pause]', q.mbar); x.innerHTML = icon(this.paused || !m.moving ? 'play' : 'pause'); x.classList.toggle('on', this.paused && m.moving); x.classList.toggle('off', !m.moving); });
    this.set('wt', m.waiting, (v) => $('[data-m=wait]', q.mbar).classList.toggle('on', v));
    this.set('rt', this.rate, (v) => { $('.rt', q.mbar).textContent = `×${v}`; });
    this.set('wn', `${Math.round(e.windDir * 20)}|${windKnots(e.wind)}|${e.storm > 0.45 ? 'шторм' : e.fog > 0.4 ? 'туман' : ''}`, (v) => { const [, kn, wx] = v.split('|'); $('span', q.mwind).textContent = wx || `${kn} уз`; this.#rose(e.windDir); });
    if (s) {
      if ((s.type === 'token' && !m.visible(s.ref)) || (s.type === 'poi' && !m.pois.includes(s.ref)) || (s.type === 'dig' && !p.maps.includes(s.ref))) this.select(null);
      else if ((s.etaT -= 0.2) <= 0) { this.#eta(); this.card(); }
    }
    this.ui.drawTut(g.quests.tut);
  }
  // Подпись запоминается, пока фишка та же: сюжетный пират, ставший обычным, теряет имя и на карте
  #title(t) { let v = this.titles.get(t); if (!v || v.n !== t.name || v.k !== t.kind || v.c !== t.nation) { v = { n: t.name, k: t.kind, c: t.nation, v: this.g.map.describe(t).title }; this.titles.set(t, v); } return v.v; }
  // Роза ветров: стрелка показывает, куда дует
  #rose(a) {
    const c = this.wind, W = 112, R = W / 2; c.clearRect(0, 0, W, W); c.save(); c.translate(R, R);
    c.strokeStyle = 'rgba(247,238,218,.35)'; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, R - 6, 0, 7); c.stroke();
    c.fillStyle = 'rgba(247,238,218,.8)'; c.font = '800 20px "Alegreya Sans",sans-serif'; c.textAlign = 'center'; c.fillText('N', 0, -R + 26);
    c.rotate(Math.PI - a); c.beginPath(); c.moveTo(0, -34); c.lineTo(17, 0); c.lineTo(6, 0); c.lineTo(6, 30); c.lineTo(-6, 30); c.lineTo(-6, 0); c.lineTo(-17, 0); c.closePath(); c.fillStyle = '#67b6dd'; c.fill(); c.restore();
  }

  // ————— Рисование —————
  txt(s, x, y, sz, col = INK, w = 700) { const c = this.c; c.font = `${w} ${sz}px "Alegreya Sans",sans-serif`; c.textAlign = 'center'; c.lineWidth = 3.5; c.lineJoin = 'round'; c.strokeStyle = 'rgba(246,234,204,.92)'; c.strokeText(s, x, y); c.fillStyle = col; c.fillText(s, x, y); }
  #pin(x, y, col) { const c = this.c; c.beginPath(); c.moveTo(x, y); c.lineTo(x - 8, y - 15); c.arc(x, y - 20, 9.5, Math.PI * 0.85, Math.PI * 2.15); c.closePath(); c.fillStyle = col; c.strokeStyle = INK; c.lineWidth = 2; c.fill(); c.stroke(); c.beginPath(); c.arc(x, y - 20, 3, 0, 7); c.fillStyle = INK; c.fill(); }
  draw() {
    const g = this.g, m = g.map, f = m.fleet, p = g.profile, c = this.c, W = this.w, H = this.h, k = this.k, e = g.env; if (!g.ready) return;
    if (this.maskDirty) { this.art.updateMask(p.explored); this.maskDirty = false; }
    const lim = WORLD_HALF * 1.02; this.cx = clamp(this.cx, -lim, lim); this.cz = clamp(this.cz, -lim, lim);
    c.setTransform(this.d, 0, 0, this.d, 0, 0); this.art.draw(c, W, H, this.cx, this.cz, k);
    const P = (x, z) => this.P(x, z), on = (x, y, r = 60) => x > -r && y > -r && x < W + r && y < H + r, beat = 0.5 + 0.5 * Math.sin(this.pulse * 4);
    const night = 1 - e.daylight; if (night > 0.03) { c.fillStyle = `rgba(22,30,72,${0.3 * night})`; c.fillRect(0, 0, W, H); }
    for (const s of e.storms) { const [x, y] = P(s.x, s.z), r = s.r * k; if (!on(x, y, r)) continue; const gr = c.createRadialGradient(x, y, r * 0.15, x, y, r); gr.addColorStop(0, `rgba(48,52,78,${0.62 * (s.fade ?? 1)})`); gr.addColorStop(1, 'rgba(48,52,78,0)'); c.fillStyle = gr; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
    const [fx, fy] = P(f.x, f.z);
    // Обзор марсовых
    c.beginPath(); c.arc(fx, fy, m.sight() * k, 0, 7); c.setLineDash([3, 7]); c.strokeStyle = 'rgba(70,46,22,.45)'; c.lineWidth = 1.5; c.stroke(); c.setLineDash([]);
    // Курс
    if (f.path) {
      c.beginPath(); c.moveTo(fx, fy); let x = fx, y = fy;
      for (let i = f.pi; i < f.path.length; i++) { [x, y] = P(f.path[i].x, f.path[i].z); c.lineTo(x, y); }
      c.setLineDash([7, 7]); c.lineDashOffset = -this.pulse * (this.paused ? 0 : 14); c.strokeStyle = RED; c.lineWidth = 3; c.lineCap = 'round'; c.stroke(); c.setLineDash([]); c.lineDashOffset = 0;
      if (f.dest && f.dest.kind !== 'port' && f.dest.kind !== 'token') { c.beginPath(); c.moveTo(x - 6, y - 6); c.lineTo(x + 6, y + 6); c.moveTo(x + 6, y - 6); c.lineTo(x - 6, y + 6); c.stroke(); }
    }
    // Порты
    const sel = this.sel, big = k > 0.19, names = [];
    for (const q of g.world.ports) {
      if (!p.known[q.id]) continue;
      const [x, y] = P(q.shoreX, q.shoreZ); if (!on(x, y)) continue;
      const cap = q.kind === 'capital' || q.kind === 'free', r = cap ? 11 : q.kind === 'colony' || q.kind === 'pirate' ? 9 : 7.5, st = g.portStatus(q);
      if (sel && sel.ref === q) { c.beginPath(); c.arc(x, y, r + 7, 0, 7); c.strokeStyle = RED; c.lineWidth = 3; c.stroke(); }
      MapArt.port(c, x, y, q, r);
      if (st !== 'open') { c.beginPath(); c.arc(x, y, r + 3.5, 0, 7); c.strokeStyle = st === 'raid' ? GOLD : '#d8321a'; c.lineWidth = 2.5; c.setLineDash(st === 'closed' ? [4, 4] : []); c.stroke(); c.setLineDash([]); }
      if (p.factories[q.id]) { c.fillStyle = GOLD; c.beginPath(); c.arc(x + r * 0.9, y - r * 0.9, 4.5, 0, 7); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.5; c.stroke(); }
      if (big || cap || (sel && sel.ref === q)) names.push([q.name, x, y + r + 15, cap ? 16 : 14]);
    }
    // Подписи поверх всех значков: соседний порт не должен закрывать буквы
    for (const n of names) this.txt(...n);
    // Клады и находки
    for (const q of p.maps) { const [x, y] = P(q.x, q.z); if (!on(x, y)) continue; c.strokeStyle = '#c22a12'; c.lineWidth = 4.5; c.lineCap = 'round'; c.beginPath(); c.moveTo(x - 8, y - 8); c.lineTo(x + 8, y + 8); c.moveTo(x + 8, y - 8); c.lineTo(x - 8, y + 8); c.stroke(); if (sel && sel.ref === q) { c.beginPath(); c.arc(x, y, 16, 0, 7); c.lineWidth = 2.5; c.strokeStyle = RED; c.stroke(); } }
    for (const q of m.pois) { if (!this.#seen(q)) continue; const [x, y] = P(q.x, q.z); if (!on(x, y)) continue; c.beginPath(); c.arc(x, y, 8 + (sel && sel.ref === q ? 2 : 0), 0, 7); c.fillStyle = '#fff7e2'; c.strokeStyle = sel && sel.ref === q ? RED : INK; c.lineWidth = 2; c.fill(); c.stroke(); c.fillStyle = INK; c.font = '800 13px "Alegreya Sans",sans-serif'; c.textAlign = 'center'; c.fillText('?', x, y + 4.5); }
    // Чужие эскадры
    for (const t of m.tokens) {
      if (!m.visible(t)) continue;
      const [x, y] = P(t.x, t.z); if (!on(x, y)) continue;
      const foe = m.stance(t) === 'foe', r = t.kind === 'fisher' ? 6.5 : 8 + Math.min(5, t.ships.length * 1.3), on2 = sel && sel.ref === t;
      if (t.chase === 'fleet') { c.beginPath(); c.arc(x, y, r + 5 + beat * 4, 0, 7); c.strokeStyle = `rgba(216,50,26,${0.9 - beat * 0.5})`; c.lineWidth = 2.5; c.stroke(); }
      if (on2) { c.beginPath(); c.arc(x, y, r + 7, 0, 7); c.strokeStyle = RED; c.lineWidth = 3; c.stroke(); }
      MapArt.ship(c, x, y, t.yaw, r, t.kind === 'fisher' ? '#b9b8a2' : NATIONS[t.nation].color, foe ? '#d8321a' : '#2a1a10');
      if (foe) { c.beginPath(); c.arc(x + r * 0.9, y - r * 0.9, 3.5, 0, 7); c.fillStyle = '#d8321a'; c.fill(); }
      if (k > 0.34 || on2 || t.chase === 'fleet') this.txt(this.#title(t), x, y + r + 14, 13, foe ? '#8c1f0c' : INK);
    }
    // Цели заданий
    for (const q of g.quests.markers()) {
      const col = q.tracked ? GOLD : '#e9dcc0';
      if (q.pts) for (const a of q.pts) { const [x, y] = P(a.x, a.z); if (on(x, y)) { c.beginPath(); c.arc(x, y, 7, 0, 7); c.setLineDash([4, 3]); c.strokeStyle = INK; c.lineWidth = 2; c.stroke(); c.setLineDash([]); c.fillStyle = col; c.beginPath(); c.arc(x, y, 3.5, 0, 7); c.fill(); } }
      const o = q.port ? g.world.portById[q.port] : null, [x, y] = o ? P(o.shoreX, o.shoreZ) : P(q.x, q.z); if (!on(x, y)) continue;
      if (q.tracked && g.quests.tut) { c.beginPath(); c.arc(x, y, 18 + beat * 8, 0, 7); c.strokeStyle = `rgba(244,192,74,${1 - beat * 0.6})`; c.lineWidth = 4; c.stroke(); }
      this.#pin(x, y - (o ? 12 : 9), col);
    }
    if (sel && sel.type === 'point') { const [x, y] = P(sel.x, sel.z); c.beginPath(); c.arc(x, y, 7, 0, 7); c.fillStyle = RED; c.fill(); c.strokeStyle = '#fff7e2'; c.lineWidth = 2; c.stroke(); }
    // Наш флот
    if (sel && sel.type === 'fleet') { c.beginPath(); c.arc(fx, fy, 22, 0, 7); c.strokeStyle = RED; c.lineWidth = 3; c.stroke(); }
    MapArt.ship(c, fx, fy, f.yaw, 14, '#fff7e2', RED);
    c.beginPath(); c.arc(fx, fy, 3.2, 0, 7); c.fillStyle = NATIONS[p.nation].color; c.fill();
    // Стрелка к флоту, если он за краем
    if (!on(fx, fy, -18)) { const a = Math.atan2(fy - H / 2, fx - W / 2), r = Math.min(W, H) / 2 - 30, x = W / 2 + Math.cos(a) * r, y = H / 2 + Math.sin(a) * r; c.save(); c.translate(x, y); c.rotate(a); c.beginPath(); c.moveTo(14, 0); c.lineTo(-8, 10); c.lineTo(-3, 0); c.lineTo(-8, -10); c.closePath(); c.fillStyle = RED; c.strokeStyle = '#fff7e2'; c.lineWidth = 2.5; c.stroke(); c.fill(); c.restore(); }
    // Туман у кромки обзора
    if (e.fog > 0.25) { const gr = c.createRadialGradient(fx, fy, m.sight() * k * 0.7, fx, fy, m.sight() * k * 2.2); gr.addColorStop(0, 'rgba(226,230,224,0)'); gr.addColorStop(1, `rgba(226,230,224,${0.6 * clamp01(e.fog)})`); c.fillStyle = gr; c.fillRect(0, 0, W, H); }
  }
}
