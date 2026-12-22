// Звуки синтезируются на лету: ни одного файла в загрузке.
let ctx = null, out = null, noise = null, muted = false;
const lastAt = {};

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    out = ctx.createGain();
    out.gain.value = muted ? 0 : 0.5;
    out.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    drone();
  }
  if (ctx.state === 'suspended' && !document.hidden) ctx.resume();
}

export function setMuted(m) {
  muted = m;
  if (out) out.gain.setTargetAtTime(m ? 0 : 0.5, ctx.currentTime, 0.05);
}

export const suspend = () => ctx?.suspend();

function drone() {
  const f = ctx.createBiquadFilter(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
  f.type = 'lowpass'; f.frequency.value = 210; g.gain.value = 0.1;
  lfo.frequency.value = 0.07; lg.gain.value = 90; lfo.connect(lg).connect(f.frequency); lfo.start();
  for (const hz of [55, 55.4, 82.2, 98]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz; o.connect(f); o.start(); }
  f.connect(g).connect(out);
}

function tone(type, from, to, len, vol, at = 0) {
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + len);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + len);
}

function hiss(hz, len, vol, q = 1, at = 0) {
  const t = ctx.currentTime + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noise;
  f.type = 'bandpass'; f.frequency.value = hz; f.Q.value = q;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + len);
  s.connect(f).connect(g).connect(out);
  s.start(t, Math.random() * 0.5, len);
}

const bell = (hz, vol, at = 0) => { tone('sine', hz, hz * 0.995, 1.6, vol, at); tone('sine', hz * 2.76, hz * 2.75, 0.8, vol * 0.4, at); };

const SFX = {
  shoot: () => { hiss(2600, 0.06, 0.1); tone('triangle', 620, 240, 0.07, 0.07); },
  hit: () => hiss(900, 0.05, 0.13),
  kill: () => { hiss(420, 0.16, 0.3); tone('square', 150, 50, 0.14, 0.09); },
  burst: () => { hiss(260, 0.28, 0.4); tone('sine', 120, 40, 0.25, 0.25); },
  hurt: () => { tone('sawtooth', 210, 60, 0.35, 0.28); hiss(700, 0.2, 0.3); },
  dead: () => { tone('sawtooth', 160, 30, 1.4, 0.3); bell(98, 0.35, 0.2); },
  dash: () => hiss(1500, 0.16, 0.22, 0.6),
  drop: () => tone('sine', 520 + Math.random() * 120, 880, 0.06, 0.06),
  nova: () => { tone('sawtooth', 90, 320, 0.3, 0.2); hiss(600, 0.45, 0.4, 0.5); bell(220, 0.16); },
  bolt: () => tone('sine', 380, 260, 0.14, 0.07),
  leap: () => { tone('sawtooth', 120, 260, 0.16, 0.12); hiss(1100, 0.15, 0.14); },
  chant: () => { tone('sawtooth', 110, 116, 0.6, 0.08); tone('sawtooth', 138, 131, 0.6, 0.07); },
  slam: () => { tone('sine', 110, 32, 0.4, 0.4); hiss(200, 0.3, 0.35); },
  roar: () => { tone('sawtooth', 70, 38, 1.2, 0.35); hiss(320, 1, 0.4, 0.4); },
  wave: () => bell(147, 0.14),
  clear: () => { bell(196, 0.2); bell(294, 0.16, 0.18); },
  bossdead: () => { tone('sawtooth', 90, 24, 2, 0.35); hiss(240, 1.6, 0.5, 0.4); bell(98, 0.4, 0.3); bell(147, 0.3, 0.8); },
  heal: () => { bell(392, 0.12); bell(523, 0.1, 0.1); },
  pick: () => { bell(262, 0.14); hiss(1800, 0.08, 0.08); },
  tap: () => tone('triangle', 330, 220, 0.05, 0.1),
};

export function sfx(name) {
  if (!ctx || muted || ctx.state !== 'running' || !SFX[name]) return;
  if (ctx.currentTime - (lastAt[name] ?? -1) < 0.045) return; // залп одинаковых звуков сливается в шум
  lastAt[name] = ctx.currentTime;
  SFX[name]();
}
