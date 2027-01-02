// Весь звук синтезируется на лету: ни одного файла.
import { clamp, dist } from '../core/math.js';

const hz = (n) => 440 * 2 ** ((n - 69) / 12);
// Своя мелодия в духе морской песни, ре дорийский, 6/8. [нота, длительность в восьмых]; 0 — пауза
const TUNE = [[62, 2], [65, 1], [69, 3], [67, 2], [65, 1], [64, 3], [62, 2], [64, 1], [65, 2], [67, 1], [69, 6], [72, 2], [71, 1], [69, 3], [67, 2], [69, 1], [65, 3], [64, 2], [62, 1], [60, 2], [64, 1], [62, 6], [69, 2], [69, 1], [72, 3], [74, 2], [72, 1], [69, 3], [67, 2], [65, 1], [67, 2], [69, 1], [64, 6], [65, 2], [64, 1], [62, 3], [60, 2], [62, 1], [57, 3], [60, 2], [62, 1], [64, 2], [60, 1], [62, 6], [0, 12]];
const BASS = [50, 48, 50, 45, 53, 48, 50, 50, 53, 55, 50, 45, 46, 48, 45, 50, 50, 50];

export class Audio {
  constructor(game) { this.game = game; this.sfxV = 1; this.musV = 0.5; this.ctx = null; this.n = 0; this.#wire(); }
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume().catch(() => {}); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    try { this.ctx = new C(); } catch { return; }
    const c = this.ctx; this.out = c.createDynamicsCompressor(); this.out.threshold.value = -14; this.out.ratio.value = 5; this.out.connect(c.destination);
    this.sfx = c.createGain(); this.mus = c.createGain(); this.amb = c.createGain(); this.sfx.connect(this.out); this.mus.connect(this.out); this.amb.connect(this.sfx);
    const len = c.sampleRate * 2; this.noise = c.createBuffer(1, len, c.sampleRate); const d = this.noise.getChannelData(0); let s = 987654321; for (let i = 0; i < len; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; d[i] = (s >>> 0) / 2147483648 - 1; }
    const loop = (type, f, q) => { const n = c.createBufferSource(); n.buffer = this.noise; n.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; n.connect(b).connect(g).connect(this.amb); n.start(); return { b, g }; };
    this.sea = loop('lowpass', 420, 0.3); this.wash = loop('bandpass', 1100, 0.5); this.wind = loop('bandpass', 500, 2.2); this.rain = loop('highpass', 2600, 0.3);
    this.volume(this.sfxV, this.musV); this.nextNote = c.currentTime + 2; this.ti = 0; this.bi = 0; this.beat = 0;
  }
  volume(s, m) { this.sfxV = s; this.musV = m; if (!this.ctx) return; const t = this.ctx.currentTime; this.sfx.gain.setTargetAtTime(s * 0.9, t, 0.05); this.mus.gain.setTargetAtTime(m * 0.28, t, 0.1); }
  suspend() { this.ctx && this.ctx.suspend().catch(() => {}); }
  resume() { this.ctx && this.ctx.resume().catch(() => {}); }
  // Громкость и панорама по положению относительно игрока
  #at(x, z, far = 420) { const p = this.game.player, d = dist(x, z, p.x, p.z), v = clamp(1 - d / far, 0, 1); return { v: v * v, pan: clamp((x - p.x) / 160, -0.8, 0.8), delay: Math.min(0.9, d / 340) }; }
  #chain(pan) { const g = this.ctx.createGain(); if (this.ctx.createStereoPanner) { const p = this.ctx.createStereoPanner(); p.pan.value = pan; g.connect(p).connect(this.sfx); } else g.connect(this.sfx); return g; }
  burst({ t = 0, dur = 0.3, type = 'lowpass', f0 = 900, f1 = 120, q = 0.7, v = 0.5, pan = 0, att = 0.004 }) {
    if (!this.ctx || this.sfxV === 0 || v < 0.01 || this.n > 28) return; const c = this.ctx, at = c.currentTime + t, s = c.createBufferSource(); s.buffer = this.noise; const b = c.createBiquadFilter(); b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f0, at); b.frequency.exponentialRampToValueAtTime(Math.max(30, f1), at + dur);
    const g = this.#chain(pan); g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(v, at + att); g.gain.exponentialRampToValueAtTime(0.0008, at + dur); s.connect(b).connect(g); s.start(at, (this.n * 0.37) % 1.4); s.stop(at + dur + 0.05); this.n++; s.onended = () => { this.n--; g.disconnect(); };
  }
  tone({ t = 0, dur = 0.2, f0 = 440, f1, type = 'sine', v = 0.2, pan = 0, out, att = 0.005 }) {
    if (!this.ctx || this.n > 34) return; const c = this.ctx, at = c.currentTime + t, o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, at); if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + dur);
    const g = out ? c.createGain() : this.#chain(pan); if (out) g.connect(out); g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(v, at + att); g.gain.exponentialRampToValueAtTime(0.0008, at + dur); o.connect(g); o.start(at); o.stop(at + dur + 0.05); this.n++; o.onended = () => { this.n--; g.disconnect(); };
  }
  cannon(x, z, cal = 12, k = 1) { const { v, pan, delay } = this.#at(x, z, 520); if (v < 0.02) return; const big = clamp(cal / 42, 0.15, 1); this.burst({ t: delay, dur: 0.35 + big * 0.5, f0: 2400 - big * 900, f1: 90, v: v * (0.45 + big * 0.35) * k, pan }); this.tone({ t: delay, dur: 0.22 + big * 0.28, f0: 130 - big * 45, f1: 34, v: v * (0.4 + big * 0.35) * k, pan }); }
  ui(k) {
    if (!this.ctx || !this.sfxV) return;
    if (k === 'tick') this.tone({ dur: 0.05, f0: 950, f1: 700, type: 'triangle', v: 0.06 }); else if (k === 'click') { this.tone({ dur: 0.07, f0: 420, f1: 260, type: 'triangle', v: 0.1 }); this.burst({ dur: 0.03, type: 'highpass', f0: 2500, f1: 1500, v: 0.05 }); }
    else if (k === 'deny') { this.tone({ dur: 0.14, f0: 190, f1: 130, type: 'triangle', v: 0.16 }); } else if (k === 'coin') [0, 0.07, 0.13].forEach((t, i) => this.tone({ t, dur: 0.28, f0: [1870, 2350, 2790][i], type: 'triangle', v: 0.07 }));
    else if (k === 'level') [62, 66, 69, 74].forEach((n, i) => this.tone({ t: i * 0.1, dur: 0.6, f0: hz(n), type: 'triangle', v: 0.13 })); else if (k === 'alarm') [0, 0.18, 0.36].forEach((t) => { this.tone({ t, dur: 0.5, f0: 1180, type: 'triangle', v: 0.1 }); this.tone({ t, dur: 0.35, f0: 2790, v: 0.05 }); });
    else if (k === 'bell') [0, 0.32].forEach((t) => { this.tone({ t, dur: 1.5, f0: 1245, v: 0.085, att: 0.002 }); this.tone({ t, dur: 0.9, f0: 1245 * 2.71, v: 0.028, att: 0.002 }); this.tone({ t, dur: 0.5, f0: 1245 * 5.2, v: 0.012, att: 0.002 }); });
    else if (k === 'steel') [0, 0.12, 0.2, 0.34].forEach((t, i) => this.burst({ t, dur: 0.12, type: 'bandpass', q: 9, f0: 3200 + i * 420, f1: 2600, v: 0.3 })); else if (k === 'volley') [0, 0.05, 0.13, 0.16, 0.24, 0.31].forEach((t) => this.burst({ t, dur: 0.14, f0: 3800, f1: 500, v: 0.25 }));
  }
  #wire() {
    const on = (t, f) => this.game.on(t, (...a) => { if (this.ctx && this.sfxV > 0) f(...a); }); let lastHit = 0, lastSpl = 0;
    on('muzzle', (x, y, z, o) => this.cannon(x, z, o.cal, 0.8));
    on('splash', (x, y, z) => { const now = this.ctx.currentTime; if (now - lastSpl < 0.06) return; lastSpl = now; const { v, pan } = this.#at(x, z, 260); this.burst({ dur: 0.45, type: 'bandpass', f0: 700, f1: 1700, q: 0.8, v: v * 0.2, pan, att: 0.03 }); });
    on('hit', (x, y, z) => { const now = this.ctx.currentTime; if (now - lastHit < 0.045) return; lastHit = now; const { v, pan } = this.#at(x, z, 360); this.burst({ dur: 0.2, type: 'bandpass', f0: 1500, f1: 380, q: 1.4, v: v * 0.6, pan }); this.tone({ dur: 0.12, f0: 210, f1: 80, type: 'square', v: v * 0.12, pan }); });
    on('explosion', (x, y, z) => { const { v, pan } = this.#at(x, z, 700); this.burst({ dur: 1.7, f0: 1500, f1: 50, v: v * 1.1, pan }); this.tone({ dur: 1.1, f0: 85, f1: 24, v: v * 0.9, pan }); });
    on('crash', (x, z, sp, a, b) => { if (a !== this.game.player && b !== this.game.player) return; this.burst({ dur: 0.5, type: 'bandpass', f0: 620, f1: 160, q: 1.3, v: 0.5 }); this.tone({ dur: 0.35, f0: 95, f1: 45, type: 'sawtooth', v: 0.14 }); });
    on('ground', (s) => { if (s !== this.game.player) return; this.burst({ dur: 0.9, f0: 380, f1: 120, v: 0.5, att: 0.05 }); }); on('sunk', (s) => { const { v, pan } = this.#at(s.x, s.z, 500); this.burst({ dur: 2.4, f0: 300, f1: 900, type: 'bandpass', q: 0.6, v: v * 0.45, pan, att: 0.4 }); this.tone({ t: 0.3, dur: 1.8, f0: 120, f1: 42, type: 'sawtooth', v: v * 0.07, pan, att: 0.3 }); });
    on('thunder', (d = 1) => { this.burst({ t: 0.25 + d * 0.6, dur: 2.6, f0: 420, f1: 50, v: 0.65, att: 0.02 }); }); on('kegDrop', () => this.burst({ dur: 0.5, type: 'bandpass', f0: 500, f1: 1200, v: 0.25, att: 0.03 }));
    on('pickup', () => this.ui('coin')); on('sails', () => this.burst({ dur: 0.32, type: 'bandpass', f0: 900, f1: 420, q: 0.8, v: 0.2, att: 0.06 })); on('ammo', () => this.ui('tick')); on('repaired', () => [0, 0.14, 0.28].forEach((t) => this.burst({ t, dur: 0.07, type: 'bandpass', f0: 1700, f1: 900, q: 3, v: 0.35 })));
    on('discover', () => [69, 74].forEach((n, i) => this.tone({ t: i * 0.14, dur: 0.7, f0: hz(n), type: 'triangle', v: 0.1 })));
    // Вертлюги трещат мелко и сухо, фитиль шипит в воде, крючья вцепляются в борт
    on('swivel', (s) => { const { v, pan } = this.#at(s.x, s.z, 260); [0, 0.07, 0.16].forEach((t, i) => this.burst({ t, dur: 0.1, f0: 4200 - i * 350, f1: 800, v: v * 0.24, pan })); });
    on('fireOut', (s) => s === this.game.player && this.burst({ dur: 0.8, type: 'highpass', f0: 5200, f1: 1700, v: 0.15, att: 0.05 }));
    on('grapple', (gr) => gr && [0, 0.09, 0.21].forEach((t, i) => { this.burst({ t, dur: 0.16, type: 'bandpass', q: 2.2, f0: 520 + i * 90, f1: 210, v: 0.32 }); this.burst({ t: t + 0.02, dur: 0.05, type: 'highpass', f0: 3400, f1: 2200, v: 0.1 }); }));
    // Сдача — три ноты вниз, павший форт — долгий обвал
    on('surrender', (s) => { const { v, pan } = this.#at(s.x, s.z, 700); [76, 72, 67].forEach((n, i) => this.tone({ t: i * 0.17, dur: 0.55, f0: hz(n), type: 'triangle', v: 0.05 + v * 0.07, pan })); });
    on('fortDown', (f) => { const { v, pan } = this.#at(f.x, f.z, 900); this.burst({ dur: 2.3, f0: 900, f1: 55, v: 0.3 + v * 0.6, pan, att: 0.02 }); this.tone({ dur: 1.5, f0: 72, f1: 27, v: 0.25 + v * 0.5, pan }); });
    on('scuttle', (s) => { const { v, pan } = this.#at(s.x, s.z, 500); this.burst({ dur: 1.6, type: 'bandpass', f0: 380, f1: 1100, q: 0.6, v: v * 0.4, pan, att: 0.3 }); });
    // Берег: рында при заходе, хлопок парусов при выходе
    on('port', () => this.ui('bell')); on('leavePort', () => [0, 0.22].forEach((t) => this.burst({ t, dur: 0.4, type: 'bandpass', f0: 820, f1: 380, q: 0.8, v: 0.2, att: 0.07 })));
    on('defeat', () => [57, 53, 50, 45].forEach((n, i) => this.tone({ t: i * 0.28, dur: 0.9, f0: hz(n), type: 'triangle', v: 0.12 })));
    on('mutiny', () => { this.ui('alarm'); this.ui('steel'); }); on('victory', () => [62, 66, 69, 74, 78, 81].forEach((n, i) => this.tone({ t: i * 0.13, dur: i === 5 ? 1.6 : 0.5, f0: hz(n), type: 'triangle', v: 0.13 })));
    on('quest', (w) => { if (w === 'fail' || w === 'abandon') this.ui('deny'); else if (w === 'accept') this.ui('tick'); }); on('prize', () => this.ui('coin')); on('relic', () => this.ui('level')); on('ignite', (s) => s === this.game.player && this.burst({ dur: 0.8, type: 'bandpass', f0: 700, f1: 1800, v: 0.3, att: 0.1 }));
  }
  frame() {
    const c = this.ctx, g = this.game; if (!c || c.state !== 'running' || !g.player) return; const t = c.currentTime, p = g.player, e = g.env, map = g.mode === 'map', calm = g.docked ? 0.35 : map ? 0.6 : 1, sp = (map ? (g.map.moving && g.map.rate > 0 ? g.map.knots() * 0.5 : 0) : Math.hypot(p.vx ?? 0, p.vz ?? 0)) || 0, sw = 0.75 + 0.25 * Math.sin(t * 0.7) * Math.sin(t * 0.31 + 1);
    this.sea.g.gain.setTargetAtTime((0.16 + 0.22 * e.storm) * sw * calm, t, 0.3); this.wash.g.gain.setTargetAtTime(clamp(sp / 14, 0, 1) * 0.085 * sw * calm, t, 0.3); this.wind.g.gain.setTargetAtTime((0.015 + 0.17 * e.storm + 0.02 * (sw - 0.6)) * calm, t, 0.5); this.wind.b.frequency.setTargetAtTime(420 + 260 * sw + 380 * e.storm, t, 0.6); this.rain.g.gain.setTargetAtTime(Math.max(0, e.storm - 0.25) * 0.09 * calm, t, 0.5);
    this.#music(t);
  }
  // Тихая гармоника: мелодия, бас и длинная пауза между куплетами
  #music(t) {
    if (!this.musV || !this.mus) return; if (this.nextNote < t - 1) this.nextNote = t + 0.1;
    while (this.nextNote < t + 0.3) {
      const [n, d] = TUNE[this.ti], len = d * 0.27, at = this.nextNote - t; if (n && !this.game.inCombat) { for (const [m, v, type] of [[1, 0.16, 'sawtooth'], [1.004, 0.1, 'sawtooth'], [2, 0.05, 'triangle']]) this.#reed(at, len * 0.97, hz(n) * m, v, type); if (this.beat % 6 === 0) { const b = BASS[this.bi++ % BASS.length]; this.#reed(at, 1.45, hz(b - 0), 0.13, 'triangle'); this.#reed(at, 1.45, hz(b + 7), 0.05, 'triangle'); } }
      this.beat = (this.beat + d) % 6; this.nextNote += len; this.ti++; if (this.ti >= TUNE.length) { this.ti = this.bi = this.beat = 0; this.nextNote += 14; }
    }
  }
  #reed(t, dur, f, v, type) { const c = this.ctx, at = c.currentTime + t, o = c.createOscillator(), lp = c.createBiquadFilter(), g = c.createGain(); o.type = type; o.frequency.value = f; lp.type = 'lowpass'; lp.frequency.value = Math.min(2200, f * 3.2); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + 0.06); g.gain.setValueAtTime(v * 0.85, at + Math.max(0.07, dur - 0.09)); g.gain.linearRampToValueAtTime(0, at + dur); o.connect(lp).connect(g).connect(this.mus); o.start(at); o.stop(at + dur + 0.02); o.onended = () => g.disconnect(); }
}
