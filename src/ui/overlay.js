// Двумерный слой поверх сцены: имена, полоски, указатели за кадром, сектор обстрела, цифры урона.
import { clamp, clamp01, dist } from '../core/math.js';
import { SIDE_ARC, sideNormal, sideFor, leadPoint } from '../sim/combat.js';
import { NATIONS } from '../data/nations.js';
import { num } from './dom.js';

const o = {}, o2 = {}, L = {};
export class Overlay {
  constructor(canvas, view, game) {
    this.c = canvas; this.x = canvas.getContext('2d'); this.v = view; this.g = game; this.pops = []; this.aim = null; this.top = 64; // ниже верхних плашек: сюда прижимаются указатели
    game.on('hit', (x, y, z, h) => {
      if (!(h.by && h.by.squad) && !(h.s && h.s.squad)) return;
      const key = h.s, last = this.pops.find((p) => p.key === key && p.t < 0.5 && p.zone === h.zone);
      if (last) { last.n += h.dmg; last.t = Math.min(last.t, 0.12); last.rake ||= h.rake; } else this.pops.push({ key, zone: h.zone, x, y: y + 3, z, n: h.dmg, t: 0, rake: h.rake, me: !!(h.s && h.s.squad) });
    });
    game.on('pickup', (f, text) => { if (text) this.pops.push({ x: f.x, y: 4, z: f.z, text, t: 0, gold: true }); });
    game.on('prize', (s, n) => this.pops.push({ x: s.x, y: 12, z: s.z, text: `Награда +${n}`, t: -0.3, gold: true }));
    this.resize();
  }
  resize() { const d = (this.d = Math.min(2, window.devicePixelRatio || 1)); this.c.width = this.v.w * d; this.c.height = this.v.h * d; }
  text(s, x, y, size, col, w = 800, align = 'center') {
    const c = this.x; c.font = `${w} ${size}px "Alegreya Sans",sans-serif`; c.textAlign = align; c.lineWidth = 3.5; c.strokeStyle = 'rgba(4,22,28,.85)'; c.lineJoin = 'round'; c.strokeText(s, x, y); c.fillStyle = col; c.fillText(s, x, y);
  }
  render(dt, alpha) {
    const c = this.x, v = this.v, g = this.g, pl = g.player;
    c.setTransform(this.d, 0, 0, this.d, 0, 0); c.clearRect(0, 0, v.w, v.h);
    if (!pl || this.hidden) return;
    this.#course(c); this.#arcs(c);
    for (const s of g.ships) this.#ship(c, s, pl);
    this.#marks(c, pl);
    for (const f of g.forts) if (f.hp > 0 && (f.mad || g.target === f) && dist(f.x, f.z, pl.x, pl.z) < 320) { v.project(f.x, f.y + 20, f.z, o); this.#bar(c, o.x - 30, o.y, 60, f.hp / f.hpMax, '#e9573a'); this.text('Форт', o.x, o.y - 5, 14, '#f7eeda'); if (g.target === f) this.#ring(c, f.x, f.z, 15, '#f4c04a'); }
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const p = this.pops[i]; p.t += dt;
      if (p.t > 1.25) { this.pops.splice(i, 1); continue; }
      if (p.t < 0) continue;
      v.project(p.x, p.y, p.z, o); const a = clamp01((1.25 - p.t) / 0.4); c.globalAlpha = a;
      const y = o.y - 24 * Math.sqrt(p.t);
      if (p.text) this.text(p.text, o.x, y, 17, '#f4c04a');
      else if (p.n >= 1) this.text((p.me ? '−' : '') + num(p.n) + (p.rake ? '!' : ''), o.x, y, clamp(14 + p.n * 0.05, 15, 30), p.me ? '#ff8a6c' : p.zone === 'sail' ? '#bfe6ff' : p.rake ? '#ffd35c' : '#fff');
      c.globalAlpha = 1;
    }
  }
  #bar(c, x, y, w, k, col, h = 5) { c.fillStyle = 'rgba(4,22,28,.8)'; c.beginPath(); c.roundRect(x - 1.5, y - 1.5, w + 3, h + 3, 4); c.fill(); c.fillStyle = col; c.beginPath(); c.roundRect(x, y, Math.max(2, w * clamp01(k)), h, 2.5); c.fill(); }
  #ring(c, x, z, r, col, dash) {
    const v = this.v; c.beginPath();
    for (let i = 0; i <= 28; i++) { const a = (i / 28) * 6.2832, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r; v.project(px, 0.5, pz, o2); i ? c.lineTo(o2.x, o2.y) : c.moveTo(o2.x, o2.y); }
    c.setLineDash(dash || []); c.strokeStyle = col; c.lineWidth = 2.5; c.stroke(); c.setLineDash([]);
  }
  #ship(c, s, pl) {
    const g = this.g, v = this.v;
    if (s === pl || s.state === 'gone' || s.state === 'sinking') return;
    const d = dist(s.x, s.z, pl.x, pl.z);
    if (d > 300) return;
    v.project(s.x, s.y + s.cls.L * 0.86 + 5, s.z, o);
    if (o.x < -40 || o.y < 20 || o.x > v.w + 40 || o.y > v.h + 30) return;
    const sel = g.target === s, hos = g.hostile(pl, s), col = s.squad ? '#8fe0b0' : s.state === 'surrendered' ? '#fff' : hos ? '#ff8a6c' : '#f7eeda';
    if (sel) this.#ring(c, s.x, s.z, s.cls.L * 0.66 + 3, hos ? '#ff6a48' : '#f7eeda', hos ? null : [7, 6]);
    if (s.state === 'surrendered') { this.text('Сдался', o.x, o.y, 15, '#fff'); return; }
    const w = clamp(s.cls.L * 1.1, 34, 62);
    if (!sel) { this.text(s.elite ? s.captain : s.cls.name, o.x, o.y - 7, 14, col, 700); const k = NATIONS[s.nation]; if (k && !s.squad && !s.elite) { c.fillStyle = k.color; c.beginPath(); c.arc(o.x - c.measureText(s.cls.name).width / 2 - 9, o.y - 11, 4.5, 0, 7); c.fill(); c.strokeStyle = '#f7eeda'; c.lineWidth = 1.4; c.stroke(); } }
    if (sel || hos || s.squad || s.hull < s.stats.hull * 0.98) { this.#bar(c, o.x - w / 2, o.y, w, s.hull / s.stats.hull, s.squad ? '#5fc08a' : hos ? '#e9573a' : '#67b6dd'); if (s.sails < s.stats.sails * 0.97) this.#bar(c, o.x - w / 2, o.y + 8, w, s.sails / s.stats.sails, '#f7eeda', 3); }
  }
  // Курс рулевого — пунктир от носа
  #course(c) {
    const g = this.g, s = g.player, v = this.v;
    if (s.state !== 'ok') return;
    if (g.autopilot) {
      const p = g.autopilot.path; c.beginPath(); v.project(s.x, 0.5, s.z, o); c.moveTo(o.x, o.y);
      for (let i = g.autopilot.pi; i < Math.min(p.length, g.autopilot.pi + 3); i++) { v.project(p[i].x, 0.5, p[i].z, o); if (o.behind) break; c.lineTo(o.x, o.y); }
      c.setLineDash([3, 10]); c.lineCap = 'round'; c.strokeStyle = 'rgba(247,238,218,.75)'; c.lineWidth = 3; c.stroke(); c.setLineDash([]); return;
    }
    const e = Math.abs(Math.atan2(Math.sin(s.heading - s.yaw), Math.cos(s.heading - s.yaw)));
    if (!this.steering && e < 0.12) return;
    const a = s.cls.L * 0.62 + 2, b = a + 26; v.project(s.x + Math.sin(s.heading) * a, 0.5, s.z + Math.cos(s.heading) * a, o); v.project(s.x + Math.sin(s.heading) * b, 0.5, s.z + Math.cos(s.heading) * b, o2);
    c.beginPath(); c.moveTo(o.x, o.y); c.lineTo(o2.x, o2.y); c.setLineDash([2, 9]); c.lineCap = 'round'; c.strokeStyle = 'rgba(247,238,218,.85)'; c.lineWidth = 4; c.stroke(); c.setLineDash([]);
    const q = Math.atan2(o2.y - o.y, o2.x - o.x); c.beginPath(); c.moveTo(o2.x + Math.cos(q) * 13, o2.y + Math.sin(q) * 13); c.lineTo(o2.x + Math.cos(q + 2.3) * 9, o2.y + Math.sin(q + 2.3) * 9); c.lineTo(o2.x + Math.cos(q - 2.3) * 9, o2.y + Math.sin(q - 2.3) * 9); c.fillStyle = 'rgba(247,238,218,.9)'; c.fill();
  }
  #wedge(c, s, side, R, fill, line) {
    const v = this.v, n = sideNormal(s, side), r0 = s.cls.B; c.beginPath();
    for (let i = 0; i <= 12; i++) { const a = n + (i / 12 - 0.5) * 2 * SIDE_ARC; v.project(s.x + Math.sin(a) * R, 0.4, s.z + Math.cos(a) * R, o); i ? c.lineTo(o.x, o.y) : c.moveTo(o.x, o.y); }
    const h = s.cls.L * 0.36, fx = Math.sin(s.yaw) * h, fz = Math.cos(s.yaw) * h, nx = Math.sin(n) * r0, nz = Math.cos(n) * r0, k = side === 0 ? 1 : -1;
    v.project(s.x + nx - fx * k, 0.4, s.z + nz - fz * k, o); v.project(s.x + nx + fx * k, 0.4, s.z + nz + fz * k, o2);
    c.lineTo(o.x, o.y); c.lineTo(o2.x, o2.y); c.closePath(); if (fill) { c.fillStyle = fill; c.fill(); } if (line) { c.strokeStyle = line; c.lineWidth = 2; c.stroke(); }
  }
  #arcs(c) {
    const g = this.g, s = g.player, t = g.target, aim = this.aim;
    if (s.state !== 'ok' || (!aim && !(t && g.inCombat))) return;
    const R = g.combat.maxRange(s), v = this.v;
    let side = -1, inArc = true;
    if (t) { const f = sideFor(s, t.x + (aim ? aim.dx : 0), t.z + (aim ? aim.dz : 0)); side = f.side; inArc = f.off <= SIDE_ARC + 0.1 && dist(s.x, s.z, t.x, t.z) < R * 1.1; }
    else if (aim && (aim.dx || aim.dz)) side = sideFor(s, s.x + aim.dx, s.z + aim.dz).side;
    for (let k = 0; k < 2; k++) {
      if (side >= 0 && k !== side) continue;
      const ready = s.reload[k] <= 0, al = aim ? 0.24 : 0.12;
      this.#wedge(c, s, k, R, !ready ? `rgba(20,40,48,${al})` : inArc ? `rgba(244,192,74,${al})` : `rgba(247,238,218,${al * 0.5})`, `rgba(247,238,218,${ready ? (aim ? 0.6 : 0.28) : 0.12})`);
    }
    if (t && inArc) { // точка упреждения и круг рассеивания
      leadPoint(s, t, s.stats.muzzle, L);
      const x = L.x + (aim ? aim.dx : 0), z = L.z + (aim ? aim.dz : 0), d = dist(s.x, s.z, x, z), r = Math.max(2.5, d * s.stats.spread * (aim ? aim.tight : 1) * 1.9);
      this.#ring(c, x, z, r, aim ? '#ffe08a' : 'rgba(255,224,138,.55)'); v.project(x, 0.5, z, o); c.fillStyle = '#ffe08a'; c.beginPath(); c.arc(o.x, o.y, 2.5, 0, 7); c.fill();
    } else if (!t && aim && (aim.dx || aim.dz)) this.#ring(c, s.x + aim.dx, s.z + aim.dz, Math.max(4, Math.hypot(aim.dx, aim.dz) * s.stats.spread * aim.tight * 1.9), '#ffe08a');
  }
  // Метка цели контракта и ближайший враг: над точкой или у края экрана
  #marks(c, pl) {
    const g = this.g, m = g.quests.marker();
    if (m) this.#pin(c, pl, m.x, m.z, '#f4c04a', m.label, m.r);
    for (const q of g.profile.maps) if (dist(q.x, q.z, pl.x, pl.z) < 420) this.#pin(c, pl, q.x, q.z, '#ff8a6c', 'Клад', 0);
    for (const f of g.floats) if (f.type === 'event') this.#pin(c, pl, f.x, f.z, '#bfe6ff', 'Сигнал', 0);
    for (const s of g.ships) {
      if (s.squad || s.role === 'dummy') continue;
      if (s.state === 'surrendered') this.#edge(c, pl, s, '#fff'); else if (s.state === 'ok' && g.hostile(pl, s) && dist(s.x, s.z, pl.x, pl.z) < 260) this.#edge(c, pl, s, '#ff6a48');
      else if (s.quest && s.quest.ally) this.#edge(c, pl, s, '#8fe0b0');
    }
    for (const p of g.world.ports) { const d = dist(p.dockX, p.dockZ, pl.x, pl.z); if (d > 340 || !g.profile.known[p.id]) continue; this.v.project(p.x, 34, p.z, o); if (o.x > 30 && o.x < this.v.w - 30 && o.y > 20 && o.y < this.v.h) { this.text(p.name, o.x, o.y, 19, NATIONS[p.nation].id === 'pirates' ? '#e9e4d8' : '#fff7e2'); } }
  }
  #edgePos(x, z) {
    const v = this.v, mx = 34, my0 = this.top, my1 = v.w < 620 ? 236 : 40; v.project(x, 2, z, o);
    const inside = !o.behind && o.x > mx && o.x < v.w - mx && o.y > my0 && o.y < v.h - my1;
    if (inside) return null;
    const pl = this.g.player, cx = v.w / 2, cy = (my0 + v.h - my1) / 2, a = Math.atan2((z - pl.z) * 0.77, x - pl.x), dx = Math.cos(a), dy = Math.sin(a), k = Math.min((v.w / 2 - mx) / Math.abs(dx || 1e-6), ((v.h - my1 - my0) / 2) / Math.abs(dy || 1e-6));
    return { x: cx + dx * k, y: cy + dy * k, a };
  }
  #arrow(c, e, col, r) { c.save(); c.translate(e.x, e.y); c.rotate(e.a); c.beginPath(); c.moveTo(r, 0); c.lineTo(-r * 0.6, r * 0.75); c.lineTo(-r * 0.25, 0); c.lineTo(-r * 0.6, -r * 0.75); c.closePath(); c.fillStyle = col; c.strokeStyle = 'rgba(4,22,28,.85)'; c.lineWidth = 3; c.lineJoin = 'round'; c.stroke(); c.fill(); c.restore(); }
  #edge(c, pl, s, col) { const e = this.#edgePos(s.x, s.z); if (e) this.#arrow(c, e, col, 11); }
  #pin(c, pl, x, z, col, label, r) {
    const d = dist(x, z, pl.x, pl.z), e = this.#edgePos(x, z);
    if (e) { this.#arrow(c, e, col, 15); this.text(`${num(d)} м`, clamp(e.x - Math.cos(e.a) * 24, 34, this.v.w - 34), e.y - Math.sin(e.a) * 24 + 5, 14, col); return; }
    if (r) this.#ring(c, x, z, r, col, [9, 9]);
    const y = o.y - 26 + Math.sin(performance.now() / 300) * 3; c.beginPath(); c.moveTo(o.x, y + 15); c.lineTo(o.x - 9, y); c.lineTo(o.x, y - 9); c.lineTo(o.x + 9, y); c.closePath(); c.fillStyle = col; c.strokeStyle = 'rgba(4,22,28,.85)'; c.lineWidth = 3; c.stroke(); c.fill(); if (label && d > 45) this.text(label, o.x, y - 15, 15, col);
  }
}
