/**
 * Риг юнита. Анимация складывается из слоёв, каждый считает своё и не знает о других:
 *   1. Походка — ступни шагают под корпусом, плечи доворачиваются, тело переносит вес.
 *   2. Действие — удар по фазам: замах → удар → доводка → возврат. У выстрела — отдача.
 *   3. Реакция — отшатнулся от попадания, шатается в оглушении.
 *   4. Жизнь в покое — дыхание, оружие покачивается, боец оглядывается.
 * На выходе — куда поставить корпус и ступни. Про Phaser риг ничего не знает, его можно проверять тестами.
 */

export type Ease = (k: number) => number;

export const ease = {
  linear: (k: number): number => k,
  outCubic: (k: number): number => 1 - (1 - k) ** 3,
  outQuart: (k: number): number => 1 - (1 - k) ** 4,
  inOutSine: (k: number): number => 0.5 - Math.cos(k * Math.PI) * 0.5,
  /** Проскакивает цель и возвращается — для отдачи и приземления. */
  outBack: (k: number): number => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2,
};

/**
 * Число, которое едет к цели за заданное время. Новая цель всегда стартует с текущего значения,
 * поэтому анимации перетекают одна в другую без рывка: следующий замах начинается прямо из доводки прошлого удара.
 */
export class Track {
  v = 0;
  private from = 0;
  private to = 0;
  private t = 0;
  private dur = 0;
  private fn: Ease = ease.linear;
  private queue: Array<[number, number, Ease]> = [];

  /** Бросить всё и ехать к новой цели. */
  go(to: number, dur: number, fn: Ease = ease.outCubic): this {
    this.queue.length = 0;
    this.start(to, dur, fn);
    return this;
  }

  /** Что делать после текущего движения. */
  then(to: number, dur: number, fn: Ease = ease.outCubic): this {
    this.queue.push([to, dur, fn]);
    return this;
  }

  set(v: number): void {
    this.queue.length = 0;
    this.v = this.from = this.to = v;
    this.t = this.dur = 0;
  }

  get busy(): boolean {
    return this.t < this.dur || this.queue.length > 0;
  }

  step(dt: number): void {
    let left = dt;
    for (let guard = 0; guard < 8; guard++) {
      if (this.t >= this.dur) {
        const next = this.queue.shift();
        if (!next) return;
        this.start(next[0], next[1], next[2]);
        continue;
      }
      const use = Math.min(left, this.dur - this.t);
      this.t += use;
      left -= use;
      this.v = this.from + (this.to - this.from) * this.fn(this.t / this.dur);
      if (left <= 0) return;
    }
  }

  private start(to: number, dur: number, fn: Ease): void {
    this.from = this.v;
    this.to = to;
    this.t = 0;
    this.dur = dur;
    this.fn = fn;
    if (dur <= 0) this.v = to;
  }
}

/** Как юнит бьёт: широкий взмах, укол, выстрел, заклинание, раздувается перед взрывом. */
export type AttackMode = 'sweep' | 'thrust' | 'shoot' | 'cast' | 'swell' | 'none';

export interface RigProfile {
  /** Есть ли ступни. Нет — юнит парит, стоит на месте или течёт. */
  feet: boolean;
  /** Цвет сапог. */
  footTint: number;
  /** Длина ступни, длина шага и ширина постановки ног — в радиусах тела. */
  foot: number;
  stride: number;
  hip: number;
  /** Сколько радиусов юнит проходит за цикл из двух шагов. Больше — реже шаг. */
  cycle: number;
  /** Разворот плеч при ходьбе, радианы. */
  sway: number;
  /** Вес 0..1: тяжёлый дольше замахивается, топает, почти не отшатывается. */
  weight: number;
  attack: AttackMode;
  /** Размах замаха, радианы. */
  arc: number;
  /** Каждый какой удар — укол вместо взмаха (0 — никогда). */
  thrustEvery: number;
  /** Цвет следа клинка; 0 — следа нет. */
  trail: number;
  /** Тело без костей: пульсирует и тянется. */
  blob?: boolean;
  /** Бежит на четырёх лапах: тело тянется и сжимается в такт. */
  gallop?: boolean;
}

const BASE: RigProfile = {
  feet: true, footTint: 0x8a8a8a, foot: 0.8, stride: 1.3, hip: 0.38, cycle: 4.2, sway: 0.15, weight: 0.4,
  attack: 'sweep', arc: 0.9, thrustEvery: 0, trail: 0,
};
const rig = (p: Partial<RigProfile>): RigProfile => ({ ...BASE, ...p });

/** Повадки по имени картинки. Кого нет в списке — ходит как обычный пехотинец. */
export const RIGS: Record<string, RigProfile> = {
  // Герои.
  kharn: rig({ footTint: 0xd6cdbb, arc: 1.05, trail: 0xff9a80, weight: 0.45 }),
  loken: rig({ footTint: 0xb4c0b6, arc: 0.9, thrustEvery: 3, trail: 0xe6f0ff }),
  tarvitz: rig({ footTint: 0x7a58ae, arc: 0.8, thrustEvery: 2, trail: 0x8ad0ff, weight: 0.3, cycle: 3.5 }),
  ahriman: rig({ footTint: 0xb23a30, attack: 'cast', weight: 0.35 }),
  abaddon: rig({ footTint: 0x4a4a54, arc: 0.95, trail: 0xffc890, weight: 0.9, foot: 0.8, hip: 0.5, cycle: 4.4, sway: 0.14 }),
  regulus: rig({ feet: false, attack: 'shoot', weight: 0.6, sway: 0.05 }),
  // Враги.
  cultist: rig({ footTint: 0x5a4038, attack: 'thrust', weight: 0.15, cycle: 3.2, sway: 0.16, foot: 0.6 }),
  bolter: rig({ footTint: 0xa8b6ac, attack: 'shoot' }),
  berserker: rig({ footTint: 0xb03024, arc: 1.1, trail: 0xff7060, weight: 0.5, sway: 0.15 }),
  kakophoni: rig({ footTint: 0xc070b0, attack: 'shoot', weight: 0.5 }),
  terminator: rig({ footTint: 0x44444c, weight: 1, foot: 0.8, hip: 0.5, cycle: 4.6, sway: 0.15, arc: 0.7 }),
  eidolon: rig({ footTint: 0x7a4a9c, weight: 0.8, arc: 1.1, trail: 0x9adcff, cycle: 4.2 }),
  lucius: rig({ footTint: 0x8a78a4, weight: 0.2, arc: 0.9, thrustEvery: 2, trail: 0xf0f0ff, cycle: 3.4 }),
  psyorb: rig({ feet: false, attack: 'none', blob: true, sway: 0 }),
  // Союзники.
  ghost: rig({ footTint: 0x9ab0c8, attack: 'shoot', weight: 0.3 }),
  rubric: rig({ footTint: 0x3a5a9a, attack: 'shoot', weight: 0.6 }),
  wolf: rig({ feet: false, attack: 'thrust', gallop: true, weight: 0.2, sway: 0.06, cycle: 4.5 }),
  turret: rig({ feet: false, attack: 'shoot', weight: 1, sway: 0 }),
  prisoner: rig({ feet: false, attack: 'none', sway: 0 }),
};

export function rigOf(art: string): RigProfile {
  return RIGS[art] ?? BASE;
}

export interface FootOut {
  x: number;
  y: number;
  rot: number;
  /** Множитель размера: поднятая нога чуть крупнее. */
  scale: number;
  /** 0 — стоит на земле, 1 — в верхней точке переноса. */
  lift: number;
}

export interface RigOut {
  /** Корпус: место, поворот, растяжение вдоль взгляда и поперёк. */
  x: number;
  y: number;
  rot: number;
  sx: number;
  sy: number;
  /** Показывать позу удара (рука с оружием вытянута). */
  strike: boolean;
  feet: [FootOut, FootOut];
  /** В этом кадре нога встала на землю: 1 или 2, иначе 0. Для пыли из-под сапог. */
  step: number;
  /** Сила ходьбы 0..1. */
  walk: number;
  /** Клинок сейчас режет воздух — рисовать след. */
  slashing: boolean;
}

export interface RigFlags {
  /** Оглушён: шатается, ноги стоят. */
  stun?: boolean;
  /** В воздухе (прыжок): ноги поджаты, походки нет. */
  air?: boolean;
  /** Несётся в рывке: вытянут вперёд, оружие выставлено. */
  dash?: boolean;
  /** Поворачиваться к цели мгновенно. */
  snap?: boolean;
  /** Скорость поворота корпуса, рад/с. */
  turn?: number;
}

const TAU = Math.PI * 2;

function wrap(a: number): number {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  if (a < -Math.PI) a += TAU;
  return a;
}

function turnTo(cur: number, target: number, maxStep: number): number {
  const d = wrap(target - cur);
  return cur + Math.max(-maxStep, Math.min(maxStep, d));
}

/**
 * Нога за цикл шага. Первая половина — стоит на земле и уезжает назад под телом,
 * вторая — отрывается и быстро переносится вперёд. Возвращает сдвиг −1..1 и подъём 0..1.
 */
export function footCycle(p: number): { off: number; lift: number } {
  p -= Math.floor(p);
  if (p < 0.5) return { off: 1 - p * 4, lift: 0 };
  const k = (p - 0.5) * 2;
  const e = k * k * (3 - 2 * k);
  return { off: -1 + e * 2, lift: Math.sin(k * Math.PI) };
}

export class Rig {
  p: RigProfile;
  /** Сглаженный поворот корпуса. */
  rot = 0;
  /** Куда смотрят ноги: по ходу движения, а не по взгляду. */
  legRot = 0;
  readonly out: RigOut = {
    x: 0, y: 0, rot: 0, sx: 1, sy: 1, strike: false, step: 0, walk: 0, slashing: false,
    feet: [
      { x: 0, y: 0, rot: 0, scale: 1, lift: 0 },
      { x: 0, y: 0, rot: 0, scale: 1, lift: 0 },
    ],
  };

  // Походка.
  private px = 0;
  private py = 0;
  private vx = 0;
  private vy = 0;
  private slowVx = 0;
  private slowVy = 0;
  private walk = 0;
  private phase = 0;
  // Действие.
  private readonly twist = new Track();
  private readonly lunge = new Track();
  private readonly squash = new Track();
  private readonly pose = new Track();
  private readonly stance = new Track();
  private aim = 0;
  private side = 1;
  private combo = 0;
  private mode: AttackMode = 'none';
  private wound = false;
  private slashLeft = 0;
  private charge = 0;
  private chargeDur = 0;
  // Реакция.
  private readonly kick = new Track();
  private readonly jolt = new Track();
  private readonly pulse = new Track();
  private kickAng = 0;
  // Покой.
  private readonly look = new Track();
  private idle = 0;
  private nextLook = 2;
  private clock = 0;
  private seed: number;

  constructor(profile: RigProfile, x: number, y: number, facing: number, seed = 0) {
    this.p = profile;
    this.seed = seed;
    this.reset(x, y, facing);
  }

  reset(x: number, y: number, facing: number): void {
    this.px = x;
    this.py = y;
    this.vx = this.vy = this.slowVx = this.slowVy = 0;
    this.walk = 0;
    this.phase = (this.seed * 0.37) % 1;
    this.rot = this.legRot = this.aim = facing;
    for (const t of [this.twist, this.lunge, this.squash, this.pose, this.stance, this.kick, this.jolt, this.pulse, this.look]) t.set(0);
    this.mode = this.p.attack;
    this.wound = false;
    this.slashLeft = 0;
    this.charge = this.chargeDur = 0;
    this.idle = 0;
    this.nextLook = 1.5 + (this.seed % 5) * 0.4;
  }

  /** Замахнулся и ждёт удара. */
  get winding(): boolean {
    return this.wound;
  }

  /** Идёт ли сейчас удар или замах. */
  get acting(): boolean {
    return this.twist.busy || this.lunge.busy || this.pose.busy;
  }

  /** С какой стороны идёт текущий взмах: 1 или −1. */
  get swingSide(): number {
    return this.side;
  }

  get swingMode(): AttackMode {
    return this.mode;
  }

  /**
   * Замах. dur — сколько секунд до удара. Каждый следующий взмах идёт с другой стороны,
   * а у фехтовальщиков часть ударов — уколы.
   */
  windup(dur: number, angle: number, mode?: AttackMode): void {
    const p = this.p;
    this.aim = angle;
    this.combo++;
    this.side = -this.side;
    let m = mode ?? p.attack;
    if (!mode && m === 'sweep' && p.thrustEvery > 0 && this.combo % p.thrustEvery === 0) m = 'thrust';
    this.mode = m;
    this.wound = true;
    this.charge = 0;
    this.chargeDur = dur;
    this.idle = 0;
    this.look.go(0, 0.1);
    const d = Math.max(0.02, dur);
    switch (m) {
      case 'sweep':
        this.twist.go(-this.side * p.arc, d, ease.outCubic);
        this.lunge.go(-0.2, d, ease.outCubic);
        this.squash.go(-0.06, d, ease.outCubic);
        this.stance.go(-0.5, d, ease.outCubic);
        break;
      case 'thrust':
        this.twist.go(-this.side * p.arc * 0.22, d, ease.outCubic);
        this.lunge.go(-0.4, d, ease.outCubic);
        this.squash.go(-0.1, d, ease.outCubic);
        this.stance.go(-0.8, d, ease.outCubic);
        break;
      case 'shoot':
        this.lunge.go(0.08, d, ease.outCubic);
        this.squash.go(0.03, d, ease.outCubic);
        this.pose.go(1, Math.min(d, 0.08), ease.linear);
        break;
      case 'cast':
        this.squash.go(-0.08, d, ease.outCubic);
        this.pulse.go(-0.04, d, ease.outCubic);
        this.lunge.go(-0.12, d, ease.outCubic);
        this.pose.go(1, d * 0.6, ease.linear);
        break;
      case 'swell':
        this.pulse.go(0.22, d, ease.inOutSine);
        break;
      case 'none':
        break;
    }
  }

  /** Удар: быстрый пронос, короткая доводка и плавный возврат в стойку. */
  strike(angle: number, mode?: AttackMode): void {
    const p = this.p;
    this.aim = angle;
    if (!this.wound) {
      // Удар без замаха (быстрые атаки): сторона всё равно меняется.
      this.combo++;
      this.side = -this.side;
      this.mode = mode ?? p.attack;
      if (!mode && this.mode === 'sweep' && p.thrustEvery > 0 && this.combo % p.thrustEvery === 0) this.mode = 'thrust';
    } else if (mode) this.mode = mode;
    this.wound = false;
    this.chargeDur = 0;
    this.idle = 0;
    const slow = 1 + p.weight * 0.6;
    const s = this.side;
    switch (this.mode) {
      case 'sweep':
        // Пронос заканчивается чуть за целью: в кадре удара оружие смотрит во врага, а не мимо.
        this.twist.go(s * p.arc * 0.45, 0.075 * slow, ease.outQuart).then(s * p.arc * 0.36, 0.07, ease.linear).then(0, 0.26 * slow, ease.inOutSine);
        this.lunge.go(0.42, 0.07 * slow, ease.outQuart).then(0.32, 0.07, ease.linear).then(0, 0.24 * slow, ease.inOutSine);
        this.squash.go(0.1, 0.06, ease.outQuart).then(0, 0.22, ease.outCubic);
        this.stance.go(1, 0.07, ease.outQuart).then(0, 0.32 * slow, ease.inOutSine);
        this.pose.go(1, 0).then(1, 0.2 * slow, ease.linear).then(0, 0);
        this.slashLeft = 0.1 * slow;
        break;
      case 'thrust':
        this.twist.go(s * 0.08, 0.06, ease.outQuart).then(0, 0.22, ease.inOutSine);
        this.lunge.go(0.75, 0.06 * slow, ease.outQuart).then(0.6, 0.07, ease.linear).then(0, 0.26 * slow, ease.inOutSine);
        this.squash.go(0.16, 0.05, ease.outQuart).then(0, 0.24, ease.outCubic);
        this.stance.go(1.3, 0.06, ease.outQuart).then(0, 0.32 * slow, ease.inOutSine);
        this.pose.go(1, 0).then(1, 0.2 * slow, ease.linear).then(0, 0);
        this.slashLeft = 0.07 * slow;
        break;
      case 'shoot':
        this.lunge.go(-0.3, 0.035, ease.outQuart).then(0, 0.2, ease.outBack);
        this.twist.go(s * 0.07, 0.035, ease.outQuart).then(0, 0.18, ease.outCubic);
        this.squash.go(-0.06, 0.035, ease.outQuart).then(0, 0.16, ease.outBack);
        this.pose.go(1, 0).then(1, 0.34, ease.linear).then(0, 0);
        break;
      case 'cast':
        this.squash.go(0.1, 0.07, ease.outQuart).then(0, 0.26, ease.outCubic);
        this.pulse.go(0.09, 0.07, ease.outQuart).then(0, 0.26, ease.outCubic);
        this.lunge.go(0.22, 0.07, ease.outQuart).then(0, 0.26, ease.inOutSine);
        this.twist.go(s * 0.1, 0.07, ease.outQuart).then(0, 0.24, ease.inOutSine);
        this.pose.go(1, 0).then(1, 0.3, ease.linear).then(0, 0);
        break;
      case 'swell':
        this.pulse.go(0.4, 0.05, ease.outQuart).then(0, 0.2, ease.outCubic);
        break;
      case 'none':
        break;
    }
  }

  /** Замах сорван (оглушили, цель ушла): спокойно вернуться в стойку. */
  relax(): void {
    this.wound = false;
    this.chargeDur = 0;
    this.twist.go(0, 0.16, ease.inOutSine);
    this.lunge.go(0, 0.16, ease.inOutSine);
    this.squash.go(0, 0.16, ease.inOutSine);
    this.stance.go(0, 0.16, ease.inOutSine);
    this.pose.go(0, 0.05, ease.linear);
    this.pulse.go(0, 0.16, ease.inOutSine);
  }

  /** Попали: отшатнулся от удара, дёрнулся и сжался. power 0..2. */
  hurt(angle: number, power = 1): void {
    const soft = 1 - this.p.weight * 0.65;
    this.kickAng = angle;
    this.kick.go(0.3 * power * soft, 0.04, ease.outQuart).then(0, 0.2, ease.outCubic);
    this.jolt.go((this.combo + this.seed) % 2 ? 0.2 * power * soft : -0.2 * power * soft, 0.04, ease.outQuart).then(0, 0.22, ease.outBack);
    if (!this.pulse.busy || this.pulse.v <= 0) this.pulse.go(-0.07 * power, 0.04, ease.outQuart).then(0, 0.16, ease.outBack);
  }

  /** Применил способность: коротко собрался и раскрылся. */
  pop(power = 1): void {
    this.pulse.go(-0.05 * power, 0.04, ease.outQuart).then(0.12 * power, 0.08, ease.outQuart).then(0, 0.22, ease.outCubic);
    this.idle = 0;
  }

  /** Приземлился после прыжка: присел под своим весом и выпрямился. */
  land(): void {
    this.squash.go(-0.16, 0.05, ease.outQuart).then(0.05, 0.12, ease.outCubic).then(0, 0.12, ease.inOutSine);
    this.pulse.go(0.1, 0.05, ease.outQuart).then(0, 0.2, ease.outCubic);
    this.stance.go(-0.6, 0.05, ease.outQuart).then(0, 0.3, ease.inOutSine);
  }

  update(dt: number, x: number, y: number, facing: number, r: number, f: RigFlags = {}): RigOut {
    const p = this.p;
    const o = this.out;
    o.step = 0;
    if (dt > 0) {
      this.clock += dt;
      // ── Скорость по сдвигу с прошлого кадра. Телепорт (рывок, перенос) походкой не считается.
      let mx = x - this.px;
      let my = y - this.py;
      this.px = x;
      this.py = y;
      let moved = Math.hypot(mx, my);
      if (moved > r * 3 || f.air || f.dash) {
        mx = my = moved = 0;
      }
      const k = Math.min(1, dt * 12);
      this.vx += (mx / dt - this.vx) * k;
      this.vy += (my / dt - this.vy) * k;
      const ks = Math.min(1, dt * 4);
      this.slowVx += (this.vx - this.slowVx) * ks;
      this.slowVy += (this.vy - this.slowVy) * ks;
      const spd = Math.hypot(this.vx, this.vy);
      const want = f.stun || f.air ? 0 : Math.min(1, spd / 70);
      this.walk += (want - this.walk) * Math.min(1, dt * 10);

      // ── Корпус смотрит на цель, ноги — по ходу. Пятится — ноги идут задом.
      this.rot = f.snap ? facing : turnTo(this.rot, facing, (f.turn ?? 14) * dt);
      let legTarget = this.rot;
      let dir = 1;
      if (spd > 25 && !f.stun) {
        const moveDir = Math.atan2(this.vy, this.vx);
        if (Math.cos(moveDir - this.rot) < -0.25) {
          dir = -1;
          legTarget = moveDir + Math.PI;
        } else legTarget = moveDir;
        // Ноги не выворачиваются дальше 60° от корпуса.
        legTarget = this.rot + Math.max(-1.05, Math.min(1.05, wrap(legTarget - this.rot)));
      }
      this.legRot = f.snap ? legTarget : turnTo(this.legRot, legTarget, 12 * dt);

      const before = Math.floor(this.phase * 2);
      this.phase += (moved / (p.cycle * r)) * dir;
      const after = Math.floor(this.phase * 2);
      if (after !== before && this.walk > 0.35) o.step = (((after % 2) + 2) % 2) + 1;

      for (const t of [this.twist, this.lunge, this.squash, this.pose, this.stance, this.kick, this.jolt, this.pulse, this.look]) t.step(dt);
      if (this.slashLeft > 0) this.slashLeft -= dt;
      if (this.chargeDur > 0) this.charge = Math.min(1, this.charge + dt / this.chargeDur);

      // ── В покое боец иногда оглядывается.
      if (this.walk < 0.05 && !this.acting && !f.stun && p.sway > 0) {
        this.idle += dt;
        if (this.idle > this.nextLook) {
          this.idle = 0;
          const n = Math.sin(this.clock * 12.9898 + this.seed * 78.233) * 43758.5453;
          const rnd = n - Math.floor(n);
          this.nextLook = 2.2 + rnd * 2.5;
          const a = (rnd < 0.5 ? -1 : 1) * (0.14 + rnd * 0.16);
          this.look.go(a, 0.45, ease.inOutSine).then(a, 0.5, ease.linear).then(0, 0.5, ease.inOutSine);
        }
      } else if (this.look.v !== 0 && !this.look.busy) this.look.go(0, 0.15, ease.inOutSine);
      else if (this.walk >= 0.05) this.idle = 0;
    }

    const w = this.walk;
    const ph = this.phase * TAU;
    const c = Math.cos(ph);
    const s = Math.sin(ph);
    const heavy = 1 + p.weight * 0.6;

    // ── Корпус.
    const acting = this.acting ? 0.35 : 1;
    let rot = this.rot + this.twist.v + this.jolt.v + this.look.v - c * p.sway * w * acting;
    rot += Math.sin(this.clock * 1.3 + this.seed) * 0.02 * (1 - w);
    if (f.stun) rot += Math.sin(this.clock * 8 + this.seed) * 0.13;
    // Перед самым ударом тело дрожит от напряжения.
    if (this.wound && this.charge > 0.55) rot += Math.sin(this.clock * 46) * 0.035 * (this.charge - 0.55) * 2.2;

    const bob = (1 - Math.cos(ph * 2)) * 0.5;
    let stretch = 1 + this.squash.v;
    let wide = 1 - this.squash.v * 0.6;
    let size = 1 + this.pulse.v + bob * 0.035 * w * heavy + Math.sin(this.clock * 2.2 + this.seed) * 0.012 * (1 - w);
    if (f.dash) {
      stretch += 0.1;
      wide -= 0.05;
    }
    if (p.blob) {
      const q = Math.sin(this.clock * 6 + this.seed) * 0.08 + w * 0.06;
      stretch += q;
      wide -= q * 0.8;
    }
    if (p.gallop) {
      stretch += s * 0.08 * w;
      wide -= s * 0.04 * w;
      size += Math.abs(s) * 0.02 * w;
    }
    o.sx = size * stretch;
    o.sy = size * wide;

    const ca = Math.cos(this.aim);
    const sa = Math.sin(this.aim);
    const cr = Math.cos(this.rot);
    const sr = Math.sin(this.rot);
    // Вес переходит на ту ногу, что стоит на земле.
    const lateral = -s * 0.08 * r * w * heavy;
    const leanX = Math.max(-0.22 * r, Math.min(0.22 * r, (this.vx - this.slowVx) * 0.025));
    const leanY = Math.max(-0.22 * r, Math.min(0.22 * r, (this.vy - this.slowVy) * 0.025));
    const kx = Math.cos(this.kickAng) * this.kick.v * r;
    const ky = Math.sin(this.kickAng) * this.kick.v * r;
    const gallop = p.gallop ? s * 0.12 * r * w : 0;
    // В рывке юнит и так летит вперёд — выпад тела поверх этого оторвал бы картинку от места.
    const lunge = f.dash ? 0 : this.lunge.v * r;
    o.x = x + ca * lunge + cr * gallop - sr * lateral + leanX + kx;
    o.y = y + sa * lunge + sr * gallop + cr * lateral + leanY + ky;
    o.rot = rot;
    o.strike = this.pose.v > 0.5 || !!f.dash;
    o.walk = w;
    o.slashing = this.slashLeft > 0;

    // ── Ступни.
    if (p.feet) {
      const cl = Math.cos(this.legRot);
      const sl = Math.sin(this.legRot);
      const lead = this.side > 0 ? 0 : 1;
      for (let i = 0; i < 2; i++) {
        const sideSign = i === 0 ? -1 : 1;
        const g = footCycle(this.phase + i * 0.5);
        const rest = -sideSign * 0.12;
        let fwd = rest + (g.off * p.stride - rest) * w;
        fwd += i === lead ? this.stance.v * 0.55 : -this.stance.v * 0.25;
        const lat = sideSign * p.hip * (1 - 0.18 * g.lift * w);
        const foot = o.feet[i];
        foot.x = x + (cl * fwd - sl * lat) * r + kx * 0.4;
        foot.y = y + (sl * fwd + cl * lat) * r + ky * 0.4;
        foot.rot = this.legRot + sideSign * 0.12;
        foot.lift = f.air ? 1 : g.lift * w;
        foot.scale = f.air ? 0.8 : 1 + g.lift * w * 0.18;
      }
    }
    return o;
  }
}
