// Боевой интерфейс и ввод: плавающий штурвал, рычаг парусов, кнопка огня, клавиатура, щипок. На карте он скрыт.
import { $, el, num, vibrate, esc } from './dom.js';
import { icon, AMMO_ICON } from './icons.js';
import { AMMO, AMMO_LIST } from '../data/ships.js';
import { NATIONS } from '../data/nations.js';
import { clamp, clamp01, dist } from '../core/math.js';
import { sideFor, SIDE_ARC } from '../sim/combat.js';
import { windKnots, seaName } from '../sim/waves.js';
import { MapArt } from './mapdraw.js';

const RING = 2 * Math.PI * 57;
export class Hud {
  constructor(root, ui) {
    this.ui = ui; this.g = ui.game; this.v = ui.view; this.ov = ui.overlay; this.root = root; this.keys = new Set(); this.t = 0; this.cache = {};
    root.innerHTML = `
      <div id="zone"></div>
      <button id="ship" class="plate" aria-label="Каюта капитана"><b></b>${icon('gear')}<div class="bar hull"><u></u><i></i></div><div class="bar sl" style="--c:#f7eeda"><i></i></div><div class="row"><span class="cr">${icon('crew')}<em></em></span><span class="au">${icon('coin')}<em></em></span></div></button>
      <div id="squad"></div>
      <button id="goal" class="plate" aria-label="Журнал">${icon('flag')}<span><b></b><small></small></span></button>
      <div id="foe" class="plate" hidden><div class="hd"><b></b><span class="th"></span></div><small><span class="kd"></span><span class="ds"></span></small><div class="two"><div class="bar h"><u></u><i></i></div><div class="bar s" style="--c:#bfe6ff"><i></i></div><div class="bar c" style="--c:#f4c04a"><i></i></div></div></div>
      <div id="mini" aria-hidden="true"><canvas width="208" height="208"></canvas><span class="lbl"></span></div>
      <div id="stick">${icon('helm')}<u></u></div>
      <div id="sails" class="plate" role="slider" aria-label="Паруса" aria-valuemin="0" aria-valuemax="3" tabindex="0"><span class="tick" style="bottom:129px">${icon('sail')}</span><span class="tick" style="bottom:88px"><s></s></span><span class="tick" style="bottom:47px"><s></s></span><span class="tick" style="bottom:5px">${icon('anchor')}</span><span class="knob"></span></div>
      <div id="speed"></div>
      <div id="guns"><div id="ammos" class="plate" hidden></div>
        <button id="keg" class="sm" aria-label="Пороховая бочка">${icon('keg')}<em></em></button><button id="rep" class="sm" aria-label="Ремонт">${icon('hammer')}<em></em></button><button id="ammo" class="sm" aria-label="Снаряды"></button>
        <button id="fire" aria-label="Огонь"><svg class="ring" viewBox="0 0 122 122"><g fill="none" stroke-width="6" stroke-linecap="butt"><circle cx="61" cy="61" r="57" stroke="rgba(4,22,28,.7)"/><path class="rl" stroke="#f4c04a" d="M58 4A57 57 0 0 0 58 118"/><path class="rr" stroke="#f4c04a" d="M64 4A57 57 0 0 1 64 118"/></g></svg>${icon('cannon')}<span>Огонь</span></button></div>
      <div id="ctx"></div><div id="grap" hidden>Крючья на борту! Уходите!<div class="bar"><i></i></div></div>`;
    this.q = {}; for (const id of ['zone', 'ship', 'squad', 'goal', 'foe', 'mini', 'stick', 'sails', 'speed', 'guns', 'ammos', 'keg', 'rep', 'ammo', 'fire', 'ctx', 'grap']) this.q[id] = $('#' + id, root);
    this.mini = $('canvas', this.q.mini).getContext('2d'); this.rl = $('.rl', root); this.rr = $('.rr', root);
    for (const r of [this.rl, this.rr]) r.style.strokeDasharray = RING / 2;
    this.#stick(); this.#sailLever(); this.#fire(); this.#buttons(); this.#keyboard(); this.#canvas(); this.#events();
  }
  set(k, v, fn) { if (this.cache[k] !== v) { this.cache[k] = v; fn(v); } }

  // ————— Штурвал —————
  #stick() {
    const z = this.q.zone, s = this.q.stick, k = $('u', s), R = 56; let id = null, cx = 0, cy = 0;
    this.home = () => { const land = innerWidth > innerHeight; s.style.left = `calc(${land ? 150 : Math.min(134, Math.round(innerWidth * 0.345))}px + var(--sl))`; s.style.top = `calc(100% - ${land ? 92 : 104}px - var(--sb))`; k.style.transform = ''; };
    this.home();
    const move = (e) => {
      let dx = e.clientX - cx, dy = e.clientY - cy; const d = Math.hypot(dx, dy);
      if (d > R) { dx *= R / d; dy *= R / d; }
      k.style.transform = `translate(${dx}px,${dy}px)`;
      if (d > 12) { this.g.steer(Math.atan2(dx, dy / 0.77)); this.ov.steering = true; }
    };
    z.addEventListener('pointerdown', (e) => { if (id !== null) return; id = e.pointerId; try { z.setPointerCapture(id); } catch { /* указатель уже отпущен */ } cx = e.clientX; cy = e.clientY; s.style.left = cx + 'px'; s.style.top = cy + 'px'; s.classList.add('on'); this.ui.audio.unlock(); });
    z.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    const end = (e) => { if (e.pointerId !== id) return; id = null; s.classList.remove('on'); this.ov.steering = false; this.home(); };
    z.addEventListener('pointerup', end); z.addEventListener('pointercancel', end); z.addEventListener('lostpointercapture', end);
  }
  #sailLever() {
    const b = this.q.sails, set = (i) => { const v = [0, 0.34, 0.67, 1][i]; if (Math.abs((this.g.player?.sailTarget ?? 0) - v) > 0.01) { this.g.setSails(v); vibrate(8); this.ui.audio.ui('tick'); } }; this.setSail = set; let id = null;
    const at = (e) => { const r = b.getBoundingClientRect(); set(clamp(Math.round(((r.bottom - 25 - e.clientY) / (r.height - 50)) * 3), 0, 3)); };
    b.addEventListener('pointerdown', (e) => { id = e.pointerId; b.setPointerCapture(id); at(e); this.ui.audio.unlock(); }); b.addEventListener('pointermove', (e) => { if (e.pointerId === id) at(e); });
    const end = () => { id = null; }; b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end);
    b.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp') this.stepSail(1); if (e.key === 'ArrowDown') this.stepSail(-1); });
  }
  sailIdx() { return Math.round((this.g.player?.sailTarget ?? 0) * 3); }
  stepSail(d) { this.setSail(clamp(this.sailIdx() + d, 0, 3)); }

  // ————— Огонь: тап — залп, удержание — прицеливание, протяжка — поправка —————
  #fire() {
    const b = this.q.fire; let id = null, x0 = 0, y0 = 0;
    const world = () => (this.v.dist * 2 * Math.tan((this.v.cam.fov * Math.PI) / 360)) / this.v.h;
    b.addEventListener('pointerdown', (e) => { if (id !== null) return; id = e.pointerId; try { b.setPointerCapture(id); } catch { /* ок */ } x0 = e.clientX; y0 = e.clientY; this.startAim(); this.ui.audio.unlock(); });
    b.addEventListener('pointermove', (e) => { if (e.pointerId !== id || !this.ov.aim) return; const dx = e.clientX - x0, dy = e.clientY - y0, k = world() * 1.3; if (Math.hypot(dx, dy) > 16) { const m = this.g.target ? 1 : 2.6; this.ov.aim.dx = dx * k * m; this.ov.aim.dz = (dy / 0.77) * k * m; } else this.ov.aim.dx = this.ov.aim.dz = 0; });
    const end = (fire) => (e) => { if (e.pointerId !== id) return; id = null; this.endAim(fire); };
    b.addEventListener('pointerup', end(true)); b.addEventListener('pointercancel', end(false));
  }
  startAim() { if (!this.ov.aim) { this.ov.aim = { t: 0, tight: 1, dx: 0, dz: 0 }; this.q.fire.classList.add('hold'); } }
  endAim(fire) {
    const a = this.ov.aim; this.ov.aim = null; this.q.fire.classList.remove('hold');
    if (!a || !fire) return;
    const g = this.g, force = this.forceT > performance.now() && this.forceOn === g.target, r = g.fire({ tight: a.tight, dx: a.dx, dz: a.dz, force });
    if (r === 'fired') { vibrate(25); this.forceT = 0; return; }
    if (r === 'peaceful') { this.forceT = performance.now() + 3500; this.forceOn = g.target; this.ui.toast('Это мирная цель. Ещё раз — и вы в ссоре с её флагом', 'bad'); }
    else if (r === 'arc') this.ui.toast('Цель вне сектора: довернитесь бортом', '', 'arc');
    else if (r === 'far') this.ui.toast('Слишком далеко для этих снарядов', '', 'far');
    this.ui.audio.ui('deny');
  }
  #buttons() {
    const g = this.g, q = this.q, ui = this.ui, on = (e, f) => e.addEventListener('click', () => { ui.audio.unlock(); f(); });
    on(q.ship, () => ui.open('cabin')); on(q.goal, () => ui.open('cabin', { tab: 'journal' }));
    on(q.rep, () => this.repair()); on(q.keg, () => this.keg());
    on(q.ammo, () => { q.ammos.hidden = !q.ammos.hidden; this.drawAmmos(); });
    q.ammos.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && g.setAmmo(b.dataset.id)) { q.ammos.hidden = true; ui.audio.ui('tick'); } });
    q.squad.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.i === 'hold') { g.squadHold = !g.squadHold; ui.toast(g.squadHold ? 'Приказ эскадре: держаться в строю за флагманом' : 'Приказ эскадре: атаковать вашу цель'); this.drawSquad(); } else if (g.takeHelm(+b.dataset.i)) ui.audio.ui('tick'); });
    q.ctx.addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) this.ctx(b.dataset.c); });
  }
  repair() { const r = this.g.useRepair(); if (r === 'none') this.ui.toast('Ремкомплекты кончились', 'bad'); else if (r === 'full') this.ui.toast('Чинить нечего'); else if (r === 'wait') this.ui.toast('Плотники ещё заняты'); }
  keg() { const r = this.g.useKeg(); if (r === 'none') this.ui.toast('Пороховых бочек нет', 'bad'); }
  ctx(c) {
    const g = this.g;
    if (c === 'board') { const b = g.boardable(); if (b) this.ui.board(b); }
    else if (c === 'leave' && g.battle && g.battle.canLeave) { g.leaveBattle(); return; }
    this.slow(true);
  }
  // ————— Сцена: выбор цели и масштаб —————
  #canvas() {
    const c = this.v.canvas, pts = new Map(); let pinch = 0, tap = null;
    const down = (e) => { pts.set(e.pointerId, e); if (pts.size === 1) tap = { x: e.clientX, y: e.clientY, t: performance.now() }; else { tap = null; const [a, b] = [...pts.values()]; pinch = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); } this.q.ammos.hidden = true; };
    const move = (e) => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e); if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch > 0) this.v.zoom = clamp((this.v.zoom * pinch) / d, 0.55, 2.1); pinch = d; } };
    const up = (e) => { pts.delete(e.pointerId); if (tap && performance.now() - tap.t < 350 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 14) this.pick(e.clientX, e.clientY); tap = null; };
    c.addEventListener('pointerdown', down); c.addEventListener('pointermove', move); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); tap = null; });
    addEventListener('wheel', (e) => { if (!this.ui.stack.length && this.g.mode === 'battle') this.v.zoom = clamp(this.v.zoom * (1 + e.deltaY * 0.001), 0.55, 2.1); }, { passive: true });
    // Короткий тап в зоне штурвала тоже выбирает цель
    let zt = null; this.q.zone.addEventListener('pointerdown', (e) => { zt = { x: e.clientX, y: e.clientY, t: performance.now() }; }); this.q.zone.addEventListener('pointerup', (e) => { if (zt && performance.now() - zt.t < 240 && Math.hypot(e.clientX - zt.x, e.clientY - zt.y) < 9) this.pick(e.clientX, e.clientY, true); });
  }
  pick(x, y, quiet) {
    const g = this.g, o = {}; let best = null, bd = 46;
    for (const s of g.ships) { if (s.squad || (s.state !== 'ok' && s.state !== 'surrendered')) continue; this.v.project(s.x, s.y + 4, s.z, o); const d = Math.hypot(o.x - x, o.y - y) - s.cls.L * 0.5; if (d < bd) { bd = d; best = s; } }
    for (const f of g.forts) { if (f.hp <= 0) continue; this.v.project(f.x, f.y + 6, f.z, o); const d = Math.hypot(o.x - x, o.y - y); if (d < Math.min(bd, 40)) { bd = d; best = f; } }
    if (best) { g.selectTarget(best); this.ui.audio.ui('tick'); } else if (!quiet && g.targetManual) g.selectTarget(null);
    this.slow(true);
  }
  // ————— Клавиатура —————
  #keyboard() {
    const K = this.keys, map = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' };
    addEventListener('keydown', (e) => {
      if (/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
      if (e.code === 'Escape') { if (this.ui.stack.length) this.ui.back(); else this.ui.open('cabin'); return; }
      if (this.ui.stack.length || !this.g.player || this.g.mode !== 'battle' || this.root.hidden) return;
      const a = map[e.code];
      if (a) { e.preventDefault(); if (document.activeElement === this.q.sails) return; if (e.repeat) return; if (a === 'up') this.stepSail(1); else if (a === 'down') this.stepSail(-1); else K.add(a); return; }
      if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) this.startAim(); }
      else if (e.repeat) return;
      else if (/^Digit[1-6]$/.test(e.code)) this.g.setAmmo(AMMO_LIST[+e.code[5] - 1]);
      else if (e.code === 'KeyR') this.repair(); else if (e.code === 'KeyQ') this.keg(); else if (e.code === 'KeyL') this.ctx('leave'); else if (e.code === 'KeyJ') this.ui.open('cabin', { tab: 'journal' });
      else if (e.code === 'Tab') { e.preventDefault(); this.cycle(); } else if (e.code === 'KeyE' || e.code === 'Enter') { const b = $('.cta', this.q.ctx); if (b) b.click(); }
    });
    addEventListener('keyup', (e) => { const a = map[e.code]; if (a) { K.delete(a); if (!K.size && this.g.player) { this.g.player.manualRudder = null; } } if (e.code === 'Space' && this.ov.aim) this.endAim(!this.ui.stack.length && this.g.mode === 'battle'); });
    addEventListener('blur', () => { K.clear(); this.ov.aim = null; if (this.g.player) this.g.player.manualRudder = null; });
  }
  cycle() { const g = this.g, p = g.player, l = g.ships.filter((s) => !s.squad && s.state === 'ok' && dist(s.x, s.z, p.x, p.z) < 260).sort((a, b) => g.hostile(p, b) - g.hostile(p, a) || dist(a.x, a.z, p.x, p.z) - dist(b.x, b.z, p.x, p.z)); if (l.length) g.selectTarget(l[(l.indexOf(g.target) + 1) % l.length]); }

  // ————— События → интерфейс —————
  #events() {
    const g = this.g, on = (e, f) => g.on(e, f);
    on('sails', () => this.drawSails()); on('gold', () => this.slow(true)); on('squad', () => this.drawSquad()); on('helm', (s, quiet) => { this.drawSquad(); this.drawSails(); if (!quiet) this.ui.toast(`Вы у штурвала: «${s.name}»`, 'good'); });
    on('items', () => this.drawItems()); on('ammo', () => this.drawItems()); on('start', () => this.refresh()); on('battleStart', () => this.refresh()); on('battleState', () => this.slow(true));
    on('grapple', (s) => { this.q.grap.hidden = !s; if (s) vibrate([60, 60, 60]); }); on('boarded', () => { this.q.grap.hidden = true; });
  }
  refresh() { this.cache = {}; this.keys.clear(); this.ov.aim = null; this.q.fire.classList.remove('hold'); this.q.grap.hidden = !this.g.grapple; this.q.ammos.hidden = true; this.drawSquad(); this.drawSails(); this.drawItems(); this.ui.drawTut(this.g.quests.tut); this.slow(true); }
  drawSails() { const i = this.sailIdx(); const k = $('.knob', this.q.sails); k.style.bottom = [5, 47, 88, 129][i] + 'px'; k.innerHTML = i ? ['', '⅓', '⅔', ''][i] || icon('sail') : icon('anchor'); this.q.sails.setAttribute('aria-valuenow', i); }
  drawItems() {
    const g = this.g, p = g.profile, s = g.player; if (!s) return;
    $('em', this.q.rep).textContent = p.items.repair || 0; $('em', this.q.keg).textContent = p.items.keg || 0;
    this.q.keg.classList.toggle('off', !p.items.keg); this.q.ammo.innerHTML = icon(AMMO_ICON[s.ammo]) + (s.ammo === 'round' ? '' : `<em>${p.ammo[s.ammo] || 0}</em>`); this.drawAmmos();
  }
  drawAmmos() { const g = this.g, p = g.profile; if (this.q.ammos.hidden) return; this.q.ammos.innerHTML = AMMO_LIST.map((id) => `<button data-id="${id}" class="${g.player.ammo === id ? 'on' : ''} ${id !== 'round' && !p.ammo[id] ? 'off' : ''}" aria-label="${AMMO[id].name}">${icon(AMMO_ICON[id])}${AMMO[id].short}<br>${id === 'round' ? '∞' : p.ammo[id] || 0}</button>`).join(''); }
  drawSquad() {
    const g = this.g; if (!g.squad) return;
    const n = g.squad.length - 1;
    // Приказ читается как состояние, а не как действие; когда кораблей много, от него остаётся значок
    this.q.squad.innerHTML = n < 1 ? '' : g.squad.map((s, i) => (s === g.player ? '' : `<button class="plate" data-i="${i}" aria-label="Взять штурвал: ${esc(s.name)}">${icon('swap')}<span>${esc(s.name)}<div class="bar" style="--c:#5fc08a"><i data-sq="${i}"></i></div></span></button>`)).join('') + `<button class="plate" data-i="hold" aria-label="Приказ эскадре: ${g.squadHold ? 'держаться в строю' : 'в атаку'}. Нажмите, чтобы сменить">${icon(g.squadHold ? 'shield' : 'sabre')}<span><small>приказ</small>${g.squadHold ? 'В строю' : 'В атаку'}</span></button>`;
    this.q.squad.classList.toggle('many', n > 2); document.body.classList.toggle('sq', n > 0);
    this.sqBars = [...this.q.squad.querySelectorAll('[data-sq]')];
  }
  // Указатели у края экрана не должны прятаться под верхними плашками
  insets() {
    const q = this.q, narrow = innerWidth < 620; let b = 0;
    for (const e of narrow ? [q.ship, q.mini, q.foe, q.goal, q.squad, this.ui.tutEl] : [q.foe, q.goal, this.ui.tutEl]) if (!e.hidden) b = Math.max(b, e.getBoundingClientRect().bottom);
    this.ov.top = Math.max(narrow ? 130 : 64, b + 26);
    // Камере тоже надо знать, сколько кадра занято сверху: иначе свой корабль уезжает под подсказку обучения
    this.v.setTop(this.ov.top);
  }

  // ————— Покадрово: только дешёвые вещи —————
  frame(dt) {
    const g = this.g, s = g.player; if (!s) return;
    if (this.keys.size) { const r = (this.keys.has('l') ? 1 : 0) - (this.keys.has('r') ? 1 : 0); s.manualRudder = r || null; if (r) { g.steer(s.yaw + s.r * 0.4); g.steered += dt * 0.5; } }
    const a = this.ov.aim; if (a) { a.t += dt; a.tight = 1 - 0.6 * clamp01(a.t / 1.3); }
    const rl = (k) => 1 - clamp01(s.reload[k] / (s.reloadMax ? s.reloadMax[k] : 1));
    this.rl.style.strokeDashoffset = (RING / 2) * (1 - rl(0)); this.rr.style.strokeDashoffset = -(RING / 2) * (1 - rl(1)) * -1;
    let cold = s.reload[0] > 0 && s.reload[1] > 0; const t = g.target;
    if (t && (t.state === 'ok' || t.hp > 0)) { const f = sideFor(s, t.x, t.z); cold = s.reload[f.side] > 0 || f.off > SIDE_ARC + 0.12 || dist(s.x, s.z, t.x, t.z) > g.combat.maxRange(s) * 1.12; }
    this.set('cold', cold, (v) => this.q.fire.classList.toggle('cold', v));
    this.t -= dt; if (this.t <= 0) { this.t = 0.12; this.slow(); }
  }
  slow(force) {
    const g = this.g, s = g.player, q = this.q, bt = g.battle; if (!s || !g.ready || g.mode !== 'battle' || !bt) return; if (force) this.t = 0.12;
    const sc = (k, e, v) => this.set(k, Math.round(clamp01(v) * 200) / 200, (x) => { e.style.transform = `scaleX(${x})`; });
    this.set('nm', s.name, (v) => { $('b', q.ship).textContent = v; });
    const hp = s.hull / s.stats.hull; sc('hull', $('.hull i', q.ship), hp); sc('hull2', $('.hull u', q.ship), hp); sc('sl', $('.sl i', q.ship), s.sails / s.stats.sails);
    this.set('hc', hp < 0.3 ? 2 : hp < 0.6 ? 1 : 0, (v) => $('.hull', q.ship).style.setProperty('--c', ['#5fc08a', '#f4c04a', '#e9573a'][v]));
    this.set('cr', `${Math.round(s.crew)}/${s.stats.crew}`, (v) => { $('.cr em', q.ship).textContent = v; }); this.set('gd', num(g.profile.gold), (v) => { $('.au em', q.ship).textContent = v; });
    this.set('spd', `${Math.max(0, Math.round(s.speed))} уз<small${s.ground > 0.05 ? ' class="bad">на мели' : `>трюм ${Math.round(s.load * 100)}%`}</small>`, (v) => { q.speed.innerHTML = v; });
    if (this.sqBars) for (const b of this.sqBars) { const x = g.squad[+b.dataset.sq]; if (x) b.style.transform = `scaleX(${clamp01(x.hull / x.stats.hull)})`; }
    this.set('rp', (g.repairT > 0 ? 'busy' : '') + (g.repairCd > 0 || !g.profile.items.repair ? ' off' : ''), (v) => { q.rep.className = 'sm ' + v; });
    if (g.grapple) $('.bar i', q.grap).style.transform = `scaleX(${clamp01(g.grapple.t / 5)})`;
    // Цель или задание
    const t = g.target; this.set('foe', !!t, (v) => { q.foe.hidden = !v; });
    // Что происходит в бою: вместо цели задания
    const fort = bt.kind === 'siege' && bt.port ? g.fortOf(bt.port) : null, showGoal = bt.kind !== 'sandbox' && (bt.had || bt.t > 0.6) && !(t && (innerWidth < 1100 || innerHeight < 420)); // в первый миг боя враг ещё не посчитан
    this.set('goalv', showGoal, (v) => { q.goal.hidden = !v; });
    if (showGoal) {
      const a = fort ? `Штурм: ${bt.port.name}` : bt.foes ? `Противников: ${bt.foes}` : bt.prizes ? 'Противник сдался' : 'Море чистое';
      const b = fort && fort.hp > 0 ? `Форт ${Math.round((fort.hp / fort.hpMax) * 100)}%${bt.foes ? `, кораблей ${bt.foes}` : ''}` : fort && bt.foes ? `Форт молчит, кораблей ${bt.foes}` : bt.canLeave ? (bt.foes ? 'Оторвались: можно уходить' : bt.prizes ? 'Заберите добычу или уходите' : g.floats.length ? 'Шлюпки подберут трофеи' : 'Можно возвращаться на карту') : bt.fort ? 'Под огнём форта не уйти' : 'Чтобы уйти, оторвитесь от врага';
      this.set('g1', a, (v) => { $('b', q.goal).textContent = v; }); this.set('g2', b, (v) => { $('small', q.goal).textContent = v; });
    }
    if (t) {
      const ship = !!t.cls, d = dist(s.x, s.z, t.x, t.z); this.set('fo', ship, (v) => q.foe.classList.toggle('fort', !v)); this.set('fn', ship ? (t.elite ? t.captain : `«${t.name}»`) : 'Форт', (v) => { $('b', q.foe).textContent = v; });
      const r = ship ? g.powerRatio(t) : (g.fortOdds(g.world.portById[t.port]) || { r: 2 }).r, hos = ship ? g.hostile(s, t) : t.mad || g.nationHostile(t.nation), th = !hos ? ['мирный', 'good'] : r < 0.65 ? ['слабее вас', 'good'] : r < 1.25 ? ['на равных', 'au'] : r < 2 ? ['сильнее вас', 'bad'] : ['не по зубам', 'bad'];
      this.set('ft', th[0], () => { const e = $('.th', q.foe); e.textContent = t.state === 'surrendered' ? 'сдался' : th[0]; e.className = 'th ' + th[1]; });
      this.set('fk', `${ship ? t.cls.name : 'Береговая батарея'} · ${(innerWidth < 620 && NATIONS[t.nation].short) || NATIONS[t.nation].name}`, (v) => { $('.kd', q.foe).textContent = v; }); this.set('fd', `${num(d)} м`, (v) => { $('.ds', q.foe).textContent = v; });
      const hk = ship ? t.hull / t.stats.hull : t.hp / t.hpMax; sc('fh', $('.h i', q.foe), hk); sc('fh2', $('.h u', q.foe), hk); sc('fs', $('.s i', q.foe), ship ? t.sails / t.stats.sails : 0); sc('fc', $('.c i', q.foe), ship ? t.crew / t.stats.crew : 0);
    }
    // Контекстные кнопки
    const b = g.boardable(); let h = '';
    // Добыча со сдавшегося — мирное и желанное дело, поэтому кнопка золотая; красная остаётся для абордажа с боем
    if (b) h += `<button class="cta ${b.state === 'surrendered' ? '' : 'red'}" data-c="board">${icon(b.state === 'surrendered' ? 'chest' : 'sabre')}${b.state === 'surrendered' ? 'Забрать добычу' : 'На абордаж'}</button>`;
    if (bt.canLeave) h += bt.foes ? `<button class="cta dim" data-c="leave">${icon('sail')}Уйти из боя</button>` : `<button class="cta ${bt.prizes ? 'dim' : ''}" data-c="leave">${icon('map')}${bt.sum.sunk + bt.sum.captured > 0 || bt.prizes ? 'Завершить бой' : 'На карту'}</button>`;
    this.set('ctx', h, (v) => { q.ctx.innerHTML = v; });
    this.#mini(s);
    const e = g.env; this.set('wl', `${windKnots(e.wind)} уз · ${seaName(g.waves.sea)}`, (v) => { $('.lbl', q.mini).textContent = v; });
    this.set('ins', `${g.quests.tut?.step}|${q.foe.hidden}|${q.goal.hidden}|${q.squad.childElementCount}|${innerWidth}|${innerHeight}`, () => this.insets());
    this.ui.veil(e);
  }
  #mini(s) {
    const c = this.mini, g = this.g, W = 208, k = 0.27, art = this.ui.art;
    c.save(); c.beginPath(); c.arc(W / 2, W / 2, W / 2, 0, 7); c.clip(); art.draw(c, W, W, s.x, s.z, k, { mask: false });
    const P = (x, z) => [W / 2 + (x - s.x) * k, W / 2 + (z - s.z) * k];
    for (const st of g.env.storms) { const [x, y] = P(st.x, st.z); c.fillStyle = `rgba(52,62,84,${0.4 * (st.fade ?? 1)})`; c.beginPath(); c.arc(x, y, st.r * k * 0.8, 0, 7); c.fill(); }
    for (const p of g.world.ports) { const [x, y] = P(p.shoreX, p.shoreZ); if (Math.hypot(x - W / 2, y - W / 2) < W) MapArt.port(c, x, y, p, 8); }
    for (const f of g.forts) { if (f.hp <= 0 || !g.fortHostile(f)) continue; const [x, y] = P(f.x, f.z); if (Math.hypot(x - W / 2, y - W / 2) > W) continue; c.beginPath(); c.arc(x, y, f.range * k, 0, 7); c.fillStyle = 'rgba(216,50,26,.13)'; c.fill(); c.strokeStyle = 'rgba(216,50,26,.7)'; c.lineWidth = 2; c.stroke(); }
    for (const o of g.ships) { if (o === s || o.state === 'gone' || o.state === 'sinking') continue; const [x, y] = P(o.x, o.z); c.fillStyle = o.squad ? '#2f9b62' : o.state === 'surrendered' ? '#fff' : g.hostile(s, o) ? '#d8321a' : '#3a5f74'; c.beginPath(); c.arc(x, y, 5.5, 0, 7); c.fill(); c.strokeStyle = '#fff7e2'; c.lineWidth = 1.5; c.stroke(); }
    // Плавающие трофеи: золотые ромбики
    for (const f of g.floats) { if (f.type !== 'loot') continue; const [x, y] = P(f.x, f.z); c.fillStyle = '#f4c04a'; c.strokeStyle = '#2a1a10'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x, y - 5); c.lineTo(x + 5, y); c.lineTo(x, y + 5); c.lineTo(x - 5, y); c.closePath(); c.fill(); c.stroke(); }
    const m = g.quests.tut ? g.quests.marker() : null; if (m) { let [x, y] = P(m.x, m.z); const d = Math.hypot(x - W / 2, y - W / 2), R = W / 2 - 14; if (d > R) { x = W / 2 + ((x - W / 2) / d) * R; y = W / 2 + ((y - W / 2) / d) * R; } c.fillStyle = '#f4c04a'; c.strokeStyle = '#2a1a10'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y - 10); c.lineTo(x + 8, y); c.lineTo(x, y + 10); c.lineTo(x - 8, y); c.closePath(); c.fill(); c.stroke(); }
    MapArt.ship(c, W / 2, W / 2, s.yaw, 13, '#fff7e2'); c.restore();
    // Ветер: стрелка на ободе показывает, куда он дует
    const a = g.env.windDir, x = W / 2 - Math.sin(a) * (W / 2 - 13), y = W / 2 - Math.cos(a) * (W / 2 - 13); c.save(); c.translate(x, y); c.rotate(Math.PI - a); c.beginPath(); c.moveTo(0, -17); c.lineTo(11, 3); c.lineTo(4, 3); c.lineTo(4, 15); c.lineTo(-4, 15); c.lineTo(-4, 3); c.lineTo(-11, 3); c.closePath(); c.fillStyle = '#1f7f9c'; c.strokeStyle = '#fff7e2'; c.lineWidth = 3; c.stroke(); c.fill(); c.restore();
  }
}
export { el };
