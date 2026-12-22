/*
  Звуки боя без файлов: шум и тон из WebAudio.
  Браузер разрешает звук только после нажатия, поэтому всё создаётся при первом play().
*/

const KEY = 'liniya-fronta:sound';
let on = true;
try {
  on = localStorage.getItem(KEY) !== 'off';
} catch {
  /* хранилище закрыто — звук включён */
}

export const soundOn = () => on;
export function setSoundOn(value: boolean) {
  on = value;
  try {
    localStorage.setItem(KEY, value ? 'on' : 'off');
  } catch {
    /* не запомним — не страшно */
  }
}

let ctx: AudioContext | null = null;
let out: GainNode;
let noise: AudioBuffer;

function audio(): AudioContext | null {
  if (!on || !navigator.userActivation?.hasBeenActive) return null;
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      on = false;
      return null;
    }
    const limit = ctx.createDynamicsCompressor();
    out = ctx.createGain();
    out.gain.value = 0.5;
    out.connect(limit).connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function hiss(a: AudioContext, at: number, len: number, vol: number, type: BiquadFilterType, from: number, to: number) {
  const src = a.createBufferSource();
  src.buffer = noise;
  const f = a.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(from, at);
  f.frequency.exponentialRampToValueAtTime(to, at + len);
  const g = a.createGain();
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + len);
  src.connect(f).connect(g).connect(out);
  src.start(at, Math.random());
  src.stop(at + len);
}

function tone(a: AudioContext, at: number, len: number, vol: number, type: OscillatorType, from: number, to: number) {
  const o = a.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, at);
  o.frequency.exponentialRampToValueAtTime(to, at + len);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + Math.min(0.02, len / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + len);
}

export type Sound = 'card' | 'boom' | 'gun' | 'rifles' | 'plane' | 'move' | 'tap' | 'win' | 'lose';

/** delay — через сколько миллисекунд. */
export function play(sound: Sound, delay = 0) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + delay / 1000;
  if (sound === 'boom') {
    hiss(a, t, 1.1, 0.9, 'lowpass', 900, 60);
    tone(a, t, 0.6, 0.8, 'sine', 95, 32);
  } else if (sound === 'gun') {
    hiss(a, t, 0.35, 0.5, 'lowpass', 2200, 120);
    tone(a, t, 0.25, 0.5, 'sine', 140, 45);
  } else if (sound === 'rifles') {
    for (let i = 0; i < 9; i++) hiss(a, t + i * 0.055 + Math.random() * 0.03, 0.07, 0.28, 'bandpass', 2600, 900);
  } else if (sound === 'plane') {
    // Мотор приближается и уходит: тон падает.
    tone(a, t, 1.8, 0.16, 'sawtooth', 128, 74);
    tone(a, t + 0.03, 1.8, 0.12, 'sawtooth', 132, 71);
  } else if (sound === 'move') {
    hiss(a, t, 0.22, 0.09, 'lowpass', 700, 200);
  } else if (sound === 'card') {
    hiss(a, t, 0.16, 0.22, 'highpass', 1400, 4200);
    tone(a, t + 0.12, 0.22, 0.2, 'sine', 170, 80);
  } else if (sound === 'tap') {
    tone(a, t, 0.05, 0.07, 'triangle', 660, 440);
  } else {
    const notes = sound === 'win' ? [196, 247, 294, 392] : [220, 208, 175, 147];
    notes.forEach((n, i) => tone(a, t + i * 0.22, 0.6, 0.22, 'triangle', n, n * 0.995));
  }
}
