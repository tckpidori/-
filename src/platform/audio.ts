/** Звуки синтезируются на лету через WebAudio: ни одного аудиофайла, игра остаётся лёгкой. */

type Sfx =
  | 'swing' | 'hit' | 'crit' | 'kill' | 'hurt' | 'q' | 'leap' | 'land' | 'roar'
  | 'rage' | 'level' | 'pickup' | 'shot' | 'warn' | 'boss' | 'tap' | 'deny' | 'round' | 'death'
  | 'block' | 'zap' | 'fire' | 'coin' | 'psi';

const MIN_GAP: Partial<Record<Sfx, number>> = {
  hit: 0.05, kill: 0.06, pickup: 0.07, shot: 0.06, warn: 0.2, hurt: 0.12, block: 0.08, zap: 0.08, fire: 0.15, psi: 0.06, swing: 0.05,
};

export class AudioKit {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private last = new Map<Sfx, number>();
  muted = false;

  constructor() {
    try {
      this.muted = localStorage.getItem('kt.muted') === '1';
    } catch {
      /* хранилище может быть закрыто */
    }
  }

  /** Браузер разрешает звук только после касания — вызываем из первого нажатия. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch {
      return;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, len);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    try {
      localStorage.setItem('kt.muted', this.muted ? '1' : '0');
    } catch {
      /* не страшно */
    }
    return this.muted;
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private burst(f0: number, f1: number, q: number, dur: number, vol: number, delay = 0): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(f0, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter).connect(g).connect(this.master!);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  play(name: Sfx): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const gap = MIN_GAP[name] ?? 0.02;
    if (now - (this.last.get(name) ?? -1) < gap) return;
    this.last.set(name, now);

    switch (name) {
      case 'swing': this.burst(900, 2600, 1.2, 0.14, 0.35); break;
      case 'hit': this.burst(420, 160, 1.5, 0.09, 0.5); this.tone('square', 150, 70, 0.07, 0.12); break;
      case 'crit': this.burst(1800, 300, 2, 0.16, 0.6); this.tone('sawtooth', 320, 90, 0.16, 0.2); break;
      case 'kill': this.burst(300, 90, 1, 0.16, 0.45); break;
      case 'hurt': this.tone('sawtooth', 190, 70, 0.16, 0.3); this.burst(250, 120, 1, 0.12, 0.3); break;
      case 'q': this.burst(500, 3200, 0.9, 0.32, 0.6); this.tone('sawtooth', 120, 340, 0.3, 0.16); break;
      case 'leap': this.burst(300, 1800, 1.4, 0.38, 0.4); break;
      case 'land': this.tone('sine', 120, 34, 0.42, 0.9); this.burst(700, 90, 0.7, 0.36, 0.6); break;
      case 'roar':
        this.tone('sawtooth', 170, 60, 0.75, 0.38);
        this.tone('sawtooth', 174, 55, 0.75, 0.3);
        this.burst(900, 240, 0.8, 0.7, 0.4);
        break;
      case 'rage':
        this.tone('sawtooth', 70, 210, 0.6, 0.4);
        this.tone('square', 105, 320, 0.6, 0.15);
        this.burst(200, 2400, 1, 0.6, 0.35);
        break;
      case 'level':
        this.tone('triangle', 523, 523, 0.14, 0.3);
        this.tone('triangle', 659, 659, 0.14, 0.3, 0.09);
        this.tone('triangle', 784, 784, 0.26, 0.3, 0.18);
        break;
      case 'pickup': this.tone('sine', 880, 1320, 0.07, 0.1); break;
      case 'shot': this.burst(1400, 500, 2, 0.07, 0.25); this.tone('square', 240, 110, 0.06, 0.08); break;
      case 'warn': this.tone('square', 660, 620, 0.09, 0.07); break;
      case 'boss':
        this.tone('sawtooth', 55, 50, 1.3, 0.5);
        this.tone('sawtooth', 82, 76, 1.3, 0.3);
        this.burst(160, 80, 0.8, 1.2, 0.4);
        break;
      case 'tap': this.tone('sine', 520, 700, 0.06, 0.16); break;
      case 'deny': this.tone('square', 150, 120, 0.09, 0.1); break;
      case 'round':
        this.tone('triangle', 392, 392, 0.2, 0.28);
        this.tone('triangle', 587, 587, 0.34, 0.28, 0.16);
        break;
      case 'block': this.tone('square', 1500, 900, 0.08, 0.14); this.burst(3200, 1400, 3, 0.1, 0.35); break;
      case 'zap': this.burst(2600, 700, 1.2, 0.16, 0.4); this.tone('sawtooth', 900, 180, 0.12, 0.1); break;
      case 'fire': this.burst(500, 1600, 0.7, 0.45, 0.45); break;
      case 'psi': this.tone('sine', 700, 1500, 0.1, 0.12); this.burst(1800, 2600, 2, 0.08, 0.12); break;
      case 'coin':
        this.tone('triangle', 1175, 1175, 0.08, 0.2);
        this.tone('triangle', 1568, 1568, 0.16, 0.2, 0.07);
        break;
      case 'death':
        this.tone('sawtooth', 220, 40, 1.2, 0.5);
        this.burst(400, 60, 0.7, 1.1, 0.5);
        break;
    }
  }
}
