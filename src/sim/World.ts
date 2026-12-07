import { Emitter } from '../core/events';
import { Grid } from '../core/grid';
import { Rng, TAU, angleDiff, clamp, dist2 } from '../core/math';
import { ATK, ENEMIES, type EnemyDef, type EnemyKind } from '../data/enemies';
import {
  ABILITY_SLOTS,
  KHARN,
  KHARN_NUM,
  MAX_LEVEL,
  cooldownAt,
  xpForLevel,
  type AbilitySlot,
  type HeroDef,
  type TalentDef,
} from '../data/hero';
import { ARENA, ENDLESS, MAX_ALIVE, PILLARS, ROUNDS, type RoundDef } from '../data/rounds';

/**
 * Симуляция боя без графики. Экран только читает это состояние и слушает события,
 * поэтому тот же код потом пойдёт в балансный симулятор.
 */

export type DamageType = 'phys' | 'warp' | 'pure';
export type EnemyState = 'move' | 'windup' | 'burst' | 'dash' | 'rest';

export interface Enemy {
  id: number;
  kind: EnemyKind;
  def: EnemyDef;
  x: number;
  y: number;
  r: number;
  hp: number;
  maxHp: number;
  armor: number;
  speed: number;
  /** Множитель урона (сила раунда). */
  power: number;
  facing: number;
  state: EnemyState;
  /** Таймер текущего состояния. */
  t: number;
  /** Время до следующей атаки. */
  cd: number;
  /** Зафиксированное направление атаки. */
  ax: number;
  ay: number;
  shotsLeft: number;
  hitDone: boolean;
  /** Что капитан делает после замаха. */
  pending: '' | 'swing' | 'scream' | 'dash' | 'slam';
  /** Сколько раз капитан уже звал свиту. */
  summons: number;
  slowUntil: number;
  slowAmt: number;
  fearUntil: number;
  /** Момент последнего попадания — для вспышки на экране. */
  hitAt: number;
  bornAt: number;
  dead: boolean;
}

export interface Telegraph {
  id: number;
  shape: 'circle' | 'cone' | 'line';
  x: number;
  y: number;
  angle: number;
  /** Радиус круга, дальность конуса или длина линии. */
  size: number;
  /** Половина угла конуса или половина ширины линии. */
  half: number;
  t: number;
  dur: number;
  dmg: number;
  push: number;
  owner: Enemy | null;
  cancelled: boolean;
}

export interface Shot {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dmg: number;
  life: number;
  dead: boolean;
}

export interface Orb {
  id: number;
  x: number;
  y: number;
  xp: number;
  /** Скорость полёта к герою; 0 — лежит. */
  pull: number;
  dead: boolean;
}

export interface Zone {
  id: number;
  x: number;
  y: number;
  r: number;
  until: number;
  tick: number;
}

export interface AbilityState {
  level: number;
  cd: number;
  /** Полная перезарядка последнего применения — для кольца на кнопке. */
  cdMax: number;
}

export interface Aim {
  dx: number;
  dy: number;
  /** 0..1 — доля максимальной дальности. */
  power: number;
}

export interface Hero {
  def: HeroDef;
  x: number;
  y: number;
  r: number;
  hp: number;
  maxHp: number;
  armor: number;
  damage: number;
  facing: number;
  moving: boolean;
  level: number;
  xp: number;
  xpNext: number;
  points: number;
  abilities: Record<AbilitySlot, AbilityState>;
  talents: Set<string>;
  /** Время до следующей атаки. */
  atkCd: number;
  /** Остаток замаха; меньше 0 — замаха нет. */
  swing: number;
  swingDur: number;
  swingAngle: number;
  leap: { t: number; dur: number; sx: number; sy: number; tx: number; ty: number; level: number } | null;
  rageUntil: number;
  rageLevel: number;
  rageDealt: number;
  /** Скорость отбрасывания. */
  kx: number;
  ky: number;
  hurtAt: number;
  dead: boolean;
}

export type RoundPhase = 'fight' | 'cleanup' | 'break' | 'over';

export interface WorldEvents extends Record<string, unknown> {
  spawn: { enemy: Enemy };
  /** Враг убран с поля. silent — без эффектов смерти. */
  kill: { enemy: Enemy; silent: boolean };
  hit: { enemy: Enemy; amount: number; crit: boolean; lethal: boolean };
  swingStart: { angle: number; dur: number };
  heroAttack: { angle: number; crit: boolean; hits: number };
  heroHurt: { amount: number; x: number; y: number };
  heal: { amount: number };
  cast: { slot: AbilitySlot; x: number; y: number; hits: number };
  leapLand: { x: number; y: number; radius: number; hits: number };
  rageEnd: { healed: number };
  levelUp: { level: number };
  pickup: { xp: number };
  shot: { shot: Shot };
  teleStart: { tele: Telegraph };
  teleFire: { tele: Telegraph; hitHero: boolean };
  round: { index: number; def: RoundDef };
  roundEnd: { index: number };
  squad: { label: string };
  captainSpawn: { enemy: Enemy };
  captainRoar: { enemy: Enemy };
  captainDead: { enemy: Enemy };
  talent: { options: [TalentDef, TalentDef] };
  gameOver: { time: number };
}

export interface MoveInput {
  /** Вектор стика, длина до 1. */
  mx: number;
  my: number;
}

const HERO_TOUCH = 10;

export class World {
  readonly events = new Emitter<WorldEvents>();
  readonly rng: Rng;
  readonly hero: Hero;
  readonly enemies: Enemy[] = [];
  readonly teles: Telegraph[] = [];
  readonly shots: Shot[] = [];
  readonly orbs: Orb[] = [];
  readonly zones: Zone[] = [];
  readonly pillars = PILLARS;

  time = 0;
  roundIndex = -1;
  roundTime = 0;
  phase: RoundPhase = 'break';
  breakLeft = 2.5;
  captain: Enemy | null = null;
  pendingTalent: [TalentDef, TalentDef] | null = null;

  stats = { kills: 0, dealt: 0, taken: 0, healed: 0, captainKilled: false };

  private nextId = 1;
  private budget = 0;
  private nextKind: EnemyKind = 'cultist';
  private nextCost = 5;
  private squadsDone = 0;
  private cleanupT = 0;
  private grid = new Grid<Enemy>(72);

  constructor(seed = 1) {
    this.rng = new Rng(seed);
    const def = KHARN;
    const mk = (): AbilityState => ({ level: 0, cd: 0, cdMax: 1 });
    this.hero = {
      def,
      x: ARENA.width / 2,
      y: ARENA.height / 2 + 160,
      r: def.radius,
      hp: def.hp,
      maxHp: def.hp,
      armor: def.armor,
      damage: def.damage,
      facing: -Math.PI / 2,
      moving: false,
      level: 1,
      xp: 0,
      xpNext: xpForLevel(1),
      points: 1,
      abilities: { q: mk(), w: mk(), e: mk(), r: mk() },
      talents: new Set(),
      atkCd: 0.3,
      swing: -1,
      swingDur: 0,
      swingAngle: 0,
      leap: null,
      rageUntil: -1,
      rageLevel: 0,
      rageDealt: 0,
      kx: 0,
      ky: 0,
      hurtAt: -9,
      dead: false,
    };
  }

  // ───────────────────────── герой: производные числа ─────────────────────────

  get raging(): boolean {
    return this.time < this.hero.rageUntil;
  }

  get currentRound(): RoundDef | null {
    return this.roundIndex >= 0 ? ROUNDS[Math.min(this.roundIndex, ROUNDS.length - 1)] : null;
  }

  /** Бонус скорости атаки от «Гвоздей Мясника»: 0 при полном здоровье, 1 при 10% ОЗ. */
  nailsBonus(): number {
    const h = this.hero;
    const frac = h.hp / h.maxHp;
    const n = KHARN_NUM.nails;
    return clamp((1 - frac) / (1 - n.fullAt), 0, 1) * n.maxBonus;
  }

  attackInterval(): number {
    return this.hero.def.attackInterval / (1 + this.nailsBonus());
  }

  /** Множитель урона от «Красного безумия». */
  rageBonus(): number {
    if (!this.raging) return 0;
    const h = this.hero;
    const steps = Math.floor((1 - h.hp / h.maxHp) * 10 + 1e-6);
    return steps * KHARN_NUM.r.perStep[h.rageLevel - 1];
  }

  /** Секунды до конца раунда; -1, если таймера нет. */
  roundLeft(): number {
    const def = this.currentRound;
    if (!def || this.phase !== 'fight' || def.duration <= 0 || !isFinite(def.duration)) return -1;
    return Math.max(0, def.duration - this.roundTime);
  }

  canLevel(slot: AbilitySlot): boolean {
    const h = this.hero;
    const a = h.abilities[slot];
    const def = h.def.abilities[slot];
    if (h.points <= 0 || a.level >= def.maxLevel) return false;
    if (slot === 'r') {
      const allowed = h.def.ultLevels.filter((l) => h.level >= l).length;
      return a.level < allowed;
    }
    return true;
  }

  levelAbility(slot: AbilitySlot): boolean {
    if (!this.canLevel(slot)) return false;
    this.hero.abilities[slot].level++;
    this.hero.points--;
    return true;
  }

  chooseTalent(id: string): void {
    if (!this.pendingTalent) return;
    if (this.pendingTalent.some((t) => t.id === id)) this.hero.talents.add(id);
    this.pendingTalent = null;
  }

  // ───────────────────────── урон и лечение ─────────────────────────

  private armorCut(armor: number): number {
    const a = Math.max(0, armor);
    return (0.06 * a) / (1 + 0.06 * a);
  }

  damageEnemy(e: Enemy, base: number, type: DamageType, crit = false): number {
    if (e.dead) return 0;
    const h = this.hero;
    let mult = 1 + this.rageBonus();
    if (this.time < e.fearUntil && h.abilities.e.level > 0) {
      mult += KHARN_NUM.e.bonus[h.abilities.e.level - 1];
    }
    if (crit) mult *= h.def.critMult;
    const cut = type === 'phys' ? this.armorCut(e.armor) : 0;
    const amount = Math.max(1, base * mult * (1 - cut));
    e.hp -= amount;
    e.hitAt = this.time;
    this.stats.dealt += amount;
    if (this.raging) h.rageDealt += amount;
    const lethal = e.hp <= 0;
    this.events.emit('hit', { enemy: e, amount, crit, lethal });
    if (lethal) this.killEnemy(e, false);
    return amount;
  }

  private killEnemy(e: Enemy, silent: boolean): void {
    if (e.dead) return;
    e.dead = true;
    for (const t of this.teles) if (t.owner === e) t.cancelled = true;
    if (!silent) {
      this.stats.kills++;
      this.dropOrb(e.x, e.y, e.def.xp);
    }
    this.events.emit('kill', { enemy: e, silent });
    if (e === this.captain) {
      this.captain = null;
      this.stats.captainKilled = true;
      this.events.emit('captainDead', { enemy: e });
      // Свита капитана гибнет вместе с ним.
      for (const other of this.enemies) if (!other.dead) this.killEnemy(other, false);
    }
  }

  healHero(amount: number): number {
    const h = this.hero;
    if (h.dead || amount <= 0) return 0;
    const real = Math.min(h.maxHp - h.hp, amount * (1 - KHARN_NUM.nails.healPenalty));
    if (real <= 0) return 0;
    h.hp += real;
    this.stats.healed += real;
    return real;
  }

  damageHero(amount: number, type: DamageType, fromX: number, fromY: number): boolean {
    const h = this.hero;
    if (h.dead || h.leap) return false;
    const cut = type === 'phys' ? this.armorCut(h.armor) : 0;
    const real = Math.max(1, amount * (1 - cut));
    h.hp -= real;
    h.hurtAt = this.time;
    this.stats.taken += real;
    if (this.raging && h.hp < 1) h.hp = 1;
    this.events.emit('heroHurt', { amount: real, x: fromX, y: fromY });
    if (h.hp <= 0) {
      h.hp = 0;
      h.dead = true;
      h.swing = -1;
      this.phase = 'over';
      this.events.emit('gameOver', { time: this.time });
    }
    return true;
  }

  private dropOrb(x: number, y: number, xp: number): void {
    if (this.orbs.length > 260) {
      // Слишком много сфер: сливаем опыт в случайную, чтобы ничего не потерять.
      this.rng.pick(this.orbs).xp += xp;
      return;
    }
    this.orbs.push({
      id: this.nextId++,
      x: x + this.rng.range(-10, 10),
      y: y + this.rng.range(-10, 10),
      xp,
      pull: 0,
      dead: false,
    });
  }

  private gainXp(xp: number): void {
    const h = this.hero;
    if (h.level >= MAX_LEVEL) return;
    h.xp += xp;
    while (h.level < MAX_LEVEL && h.xp >= h.xpNext) {
      h.xp -= h.xpNext;
      h.level++;
      h.points++;
      h.xpNext = xpForLevel(h.level);
      h.maxHp += h.def.hpPerLevel;
      h.hp += h.def.hpPerLevel;
      h.damage += h.def.damagePerLevel;
      h.armor += h.def.armorPerLevel;
      this.events.emit('levelUp', { level: h.level });
      const tier = h.def.talents.find((t) => t.level === h.level);
      if (tier) {
        this.pendingTalent = tier.options;
        this.events.emit('talent', { options: tier.options });
      }
    }
  }

  // ───────────────────────── способности ─────────────────────────

  abilityReady(slot: AbilitySlot): boolean {
    const h = this.hero;
    const a = h.abilities[slot];
    if (h.dead || a.level <= 0 || a.cd > 0 || h.leap) return false;
    if (slot === 'r' && this.raging) return false;
    return true;
  }

  cast(slot: AbilitySlot, aim?: Aim): boolean {
    if (!this.abilityReady(slot)) return false;
    const h = this.hero;
    const a = h.abilities[slot];
    const lvl = a.level;
    a.cdMax = cooldownAt(h.def.abilities[slot], lvl);
    a.cd = a.cdMax;

    if (slot === 'q') {
      const n = KHARN_NUM.q;
      let dealt = 0;
      let hits = 0;
      const crit = this.rng.chance(h.def.critChance);
      for (const e of this.enemies) {
        if (e.dead) continue;
        const reach = n.radius + e.r;
        if (dist2(e.x, e.y, h.x, h.y) <= reach * reach) {
          dealt += this.damageEnemy(e, h.damage * n.mult[lvl - 1], 'phys', crit);
          hits++;
        }
      }
      const heal = this.healHero(dealt * n.heal * (h.talents.has('q_heal') ? 2 : 1));
      if (heal > 0) this.events.emit('heal', { amount: heal });
      this.events.emit('cast', { slot, x: h.x, y: h.y, hits });
    } else if (slot === 'w') {
      const n = KHARN_NUM.w;
      let tx: number;
      let ty: number;
      if (aim) {
        const d = n.range * clamp(aim.power, 0.25, 1);
        tx = h.x + aim.dx * d;
        ty = h.y + aim.dy * d;
      } else {
        const target = this.nearestEnemy(h.x, h.y, n.range + 120);
        if (target) {
          const dx = target.x - h.x;
          const dy = target.y - h.y;
          const d = Math.hypot(dx, dy) || 1;
          const use = Math.min(d, n.range);
          tx = h.x + (dx / d) * use;
          ty = h.y + (dy / d) * use;
        } else {
          tx = h.x + Math.cos(h.facing) * n.range * 0.8;
          ty = h.y + Math.sin(h.facing) * n.range * 0.8;
        }
      }
      const p = this.clampToArena(tx, ty, h.r);
      h.leap = { t: 0, dur: n.airTime, sx: h.x, sy: h.y, tx: p.x, ty: p.y, level: lvl };
      h.swing = -1;
      h.kx = h.ky = 0;
      if (p.x !== h.x || p.y !== h.y) h.facing = Math.atan2(p.y - h.y, p.x - h.x);
      this.events.emit('cast', { slot, x: p.x, y: p.y, hits: 0 });
    } else if (slot === 'e') {
      const n = KHARN_NUM.e;
      let hits = 0;
      for (const e of this.enemies) {
        if (e.dead || e.def.boss) continue;
        const reach = n.radius + e.r;
        if (dist2(e.x, e.y, h.x, h.y) <= reach * reach) {
          e.fearUntil = this.time + n.fear[lvl - 1];
          e.state = 'move';
          e.cd = Math.max(e.cd, 0.6);
          for (const t of this.teles) if (t.owner === e) t.cancelled = true;
          hits++;
        }
      }
      this.events.emit('cast', { slot, x: h.x, y: h.y, hits });
    } else {
      const n = KHARN_NUM.r;
      h.rageLevel = lvl;
      h.rageUntil = this.time + n.time[lvl - 1];
      h.rageDealt = 0;
      this.events.emit('cast', { slot, x: h.x, y: h.y, hits: 0 });
    }
    return true;
  }

  private landLeap(): void {
    const h = this.hero;
    const leap = h.leap!;
    const n = KHARN_NUM.w;
    h.x = leap.tx;
    h.y = leap.ty;
    h.leap = null;
    h.atkCd = Math.min(h.atkCd, 0.1);
    let hits = 0;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const reach = n.radius + e.r;
      if (dist2(e.x, e.y, h.x, h.y) <= reach * reach) {
        this.damageEnemy(e, h.damage * n.mult[leap.level - 1], 'phys');
        this.slow(e, n.slow, n.slowTime);
        hits++;
      }
    }
    if (h.talents.has('w_pool')) {
      const pool = KHARN_NUM.pool;
      this.zones.push({ id: this.nextId++, x: h.x, y: h.y, r: pool.radius, until: this.time + pool.time, tick: 0 });
    }
    this.events.emit('leapLand', { x: h.x, y: h.y, radius: n.radius, hits });
  }

  private slow(e: Enemy, amount: number, time: number): void {
    const real = e.def.boss ? amount * 0.5 : amount;
    if (this.time >= e.slowUntil || real >= e.slowAmt) {
      e.slowAmt = real;
      e.slowUntil = Math.max(e.slowUntil, this.time + time);
    }
  }

  nearestEnemy(x: number, y: number, maxDist: number): Enemy | null {
    let best: Enemy | null = null;
    let bestD = maxDist * maxDist;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = dist2(e.x, e.y, x, y) - e.r * e.r;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  // ───────────────────────── шаг симуляции ─────────────────────────

  step(dt: number, input: MoveInput): void {
    if (this.phase === 'over' || this.pendingTalent) return;
    this.time += dt;
    this.stepHero(dt, input);
    this.stepRound(dt);
    this.stepEnemies(dt);
    this.stepTelegraphs(dt);
    this.stepShots(dt);
    this.stepZones(dt);
    this.stepOrbs(dt);
    this.sweep();
  }

  private stepHero(dt: number, input: MoveInput): void {
    const h = this.hero;
    if (h.dead) return;

    for (const slot of ABILITY_SLOTS) {
      const a = h.abilities[slot];
      if (a.cd > 0) a.cd = Math.max(0, a.cd - dt);
    }

    if (h.hp < h.maxHp) this.healHero(h.def.regen * dt);

    if (h.rageUntil > 0 && this.time >= h.rageUntil) {
      const healed = this.healHero(h.rageDealt * KHARN_NUM.r.heal[h.rageLevel - 1]);
      h.rageUntil = -1;
      this.events.emit('rageEnd', { healed });
    }

    if (h.leap) {
      const leap = h.leap;
      leap.t += dt;
      const k = clamp(leap.t / leap.dur, 0, 1);
      h.x = leap.sx + (leap.tx - leap.sx) * k;
      h.y = leap.sy + (leap.ty - leap.sy) * k;
      h.moving = true;
      if (k >= 1) this.landLeap();
      return;
    }

    let mx = input.mx;
    let my = input.my;
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    h.moving = len > 0.18;
    if (h.moving) {
      h.x += mx * h.def.speed * dt;
      h.y += my * h.def.speed * dt;
      h.facing = Math.atan2(my, mx);
    }
    if (h.kx !== 0 || h.ky !== 0) {
      h.x += h.kx * dt;
      h.y += h.ky * dt;
      const decay = Math.exp(-7 * dt);
      h.kx *= decay;
      h.ky *= decay;
      if (Math.abs(h.kx) + Math.abs(h.ky) < 8) h.kx = h.ky = 0;
    }
    const p = this.clampToArena(h.x, h.y, h.r);
    h.x = p.x;
    h.y = p.y;

    // Атака: только стоя на месте. Движение сбивает замах.
    if (h.swing >= 0) {
      if (h.moving) {
        h.swing = -1;
        h.atkCd = 0.12;
      } else {
        h.swing -= dt;
        if (h.swing <= 0) {
          h.swing = -1;
          this.resolveAttack();
        }
      }
    } else {
      h.atkCd -= dt;
      if (!h.moving && h.atkCd <= 0) {
        const target = this.nearestEnemy(h.x, h.y, h.def.attackRange);
        if (target) {
          const interval = this.attackInterval();
          h.swingDur = interval * 0.28;
          h.swing = h.swingDur;
          h.atkCd = interval - h.swingDur;
          h.swingAngle = Math.atan2(target.y - h.y, target.x - h.x);
          h.facing = h.swingAngle;
          this.events.emit('swingStart', { angle: h.swingAngle, dur: h.swingDur });
        }
      }
    }
  }

  private resolveAttack(): void {
    const h = this.hero;
    const range = h.def.attackRange;
    const crit = this.rng.chance(h.def.critChance);
    let hits = 0;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const dx = e.x - h.x;
      const dy = e.y - h.y;
      const reach = range + e.r;
      const d2 = dx * dx + dy * dy;
      if (d2 > reach * reach) continue;
      const close = d2 < (h.r + e.r + 6) ** 2;
      if (!close && Math.abs(angleDiff(Math.atan2(dy, dx), h.swingAngle)) > h.def.attackArc) continue;
      this.damageEnemy(e, h.damage, 'phys', crit);
      hits++;
    }
    this.events.emit('heroAttack', { angle: h.swingAngle, crit, hits });
  }

  // ───────────────────────── раунды и волны ─────────────────────────

  private stepRound(dt: number): void {
    if (this.phase === 'break') {
      this.breakLeft -= dt;
      if (this.breakLeft <= 0) this.startRound(this.roundIndex + 1);
      return;
    }
    const def = this.currentRound;
    if (!def) return;

    if (this.phase === 'cleanup') {
      this.cleanupT += dt;
      if (this.aliveCount() === 0 || this.cleanupT > 14) this.endRound();
      return;
    }

    this.roundTime += dt;

    if (def.captain) {
      if (!this.captain && this.stats.captainKilled) {
        this.endRound();
        return;
      }
    } else if (isFinite(def.duration) && this.roundTime >= def.duration) {
      this.phase = 'cleanup';
      this.cleanupT = 0;
      return;
    }

    // Отряды по расписанию.
    const squads = def.squads ?? [];
    while (this.squadsDone < squads.length && this.roundTime >= squads[this.squadsDone].at) {
      const squad = squads[this.squadsDone++];
      const at = this.spawnPoint(900);
      for (const [kind, count] of Object.entries(squad.units) as [EnemyKind, number][]) {
        for (let i = 0; i < count; i++) this.spawnNear(kind, at.x, at.y, 110);
      }
      if (squad.label) this.events.emit('squad', { label: squad.label });
    }

    // Обычный поток: копим очки угрозы и тратим на врагов.
    this.budget += this.spawnRate(def) * dt;
    let guard = 0;
    while (this.budget >= this.nextCost && this.aliveCount() < MAX_ALIVE && guard++ < 8) {
      this.budget -= this.nextCost;
      if (this.nextKind === 'cultist') {
        const at = this.spawnPoint(880);
        const n = Math.round(this.nextCost);
        for (let i = 0; i < n; i++) this.spawnNear('cultist', at.x, at.y, 90);
      } else {
        const at = this.spawnPoint(880);
        this.spawnEnemy(this.nextKind, at.x, at.y);
      }
      this.rollNext(def);
    }
    if (this.aliveCount() >= MAX_ALIVE) this.budget = Math.min(this.budget, this.nextCost);
  }

  private spawnRate(def: RoundDef): number {
    if (!isFinite(def.duration)) {
      return def.rate[0] + Math.floor(this.roundTime / ENDLESS.step) * ENDLESS.rateGrowth;
    }
    const span = def.duration > 0 ? def.duration : 60;
    const k = clamp(this.roundTime / span, 0, 1);
    return def.rate[0] + (def.rate[1] - def.rate[0]) * k;
  }

  private roundPower(def: RoundDef): number {
    if (!isFinite(def.duration)) {
      return def.power + Math.floor(this.roundTime / ENDLESS.step) * ENDLESS.powerGrowth;
    }
    return def.power;
  }

  private rollNext(def: RoundDef): void {
    const entries = Object.entries(def.weights) as [EnemyKind, number][];
    let total = 0;
    for (const [, w] of entries) total += w;
    let roll = this.rng.next() * total;
    let kind: EnemyKind = entries[0][0];
    for (const [k, w] of entries) {
      roll -= w;
      if (roll <= 0) {
        kind = k;
        break;
      }
    }
    this.nextKind = kind;
    this.nextCost = kind === 'cultist' ? this.rng.int(4, 7) : ENEMIES[kind].cost;
  }

  private startRound(index: number): void {
    this.roundIndex = Math.min(index, ROUNDS.length - 1);
    const def = ROUNDS[this.roundIndex];
    this.roundTime = 0;
    this.phase = 'fight';
    this.squadsDone = 0;
    this.budget = def.captain ? 0 : 5;
    this.rollNext(def);
    this.events.emit('round', { index: this.roundIndex, def });
    if (def.captain) {
      const at = this.spawnPoint(760);
      const boss = this.spawnEnemy(def.captain, at.x, at.y);
      boss.cd = 2;
      this.captain = boss;
      this.events.emit('captainSpawn', { enemy: boss });
    }
  }

  private endRound(): void {
    for (const e of this.enemies) if (!e.dead) this.killEnemy(e, false);
    for (const s of this.shots) s.dead = true;
    for (const t of this.teles) t.cancelled = true;
    this.phase = 'break';
    this.breakLeft = 4.5;
    const healed = this.healHero(this.hero.maxHp * 0.3);
    if (healed > 0) this.events.emit('heal', { amount: healed });
    this.events.emit('roundEnd', { index: this.roundIndex });
  }

  aliveCount(): number {
    let n = 0;
    for (const e of this.enemies) if (!e.dead) n++;
    return n;
  }

  /** Точка появления за краем экрана, но внутри арены. */
  private spawnPoint(distance: number): { x: number; y: number } {
    const h = this.hero;
    let best = { x: h.x, y: h.y };
    let bestD = -1;
    for (let i = 0; i < 8; i++) {
      const a = this.rng.range(0, TAU);
      const d = distance + this.rng.range(0, 140);
      const p = this.clampToArena(h.x + Math.cos(a) * d, h.y + Math.sin(a) * d * 0.72, 40);
      const got = dist2(p.x, p.y, h.x, h.y);
      if (got > bestD) {
        bestD = got;
        best = p;
      }
      if (got > 640 * 640) break;
    }
    return best;
  }

  private spawnNear(kind: EnemyKind, x: number, y: number, spread: number): Enemy {
    const a = this.rng.range(0, TAU);
    const d = this.rng.range(0, spread);
    return this.spawnEnemy(kind, x + Math.cos(a) * d, y + Math.sin(a) * d);
  }

  spawnEnemy(kind: EnemyKind, x: number, y: number): Enemy {
    const def = ENEMIES[kind];
    const power = this.currentRound ? this.roundPower(this.currentRound) : 1;
    const p = this.clampToArena(x, y, def.radius);
    const hp = def.hp * power;
    const e: Enemy = {
      id: this.nextId++,
      kind,
      def,
      x: p.x,
      y: p.y,
      r: def.radius,
      hp,
      maxHp: hp,
      armor: def.armor,
      speed: def.speed * this.rng.range(0.92, 1.08),
      power,
      facing: Math.atan2(this.hero.y - p.y, this.hero.x - p.x),
      state: 'move',
      t: 0,
      cd: this.rng.range(0.6, 1.8),
      ax: 1,
      ay: 0,
      shotsLeft: 0,
      hitDone: false,
      pending: '',
      summons: 0,
      slowUntil: -1,
      slowAmt: 0,
      fearUntil: -1,
      hitAt: -9,
      bornAt: this.time,
      dead: false,
    };
    this.enemies.push(e);
    this.events.emit('spawn', { enemy: e });
    return e;
  }

  // ───────────────────────── враги ─────────────────────────

  private stepEnemies(dt: number): void {
    const h = this.hero;
    this.grid.clear();
    for (const e of this.enemies) if (!e.dead) this.grid.insert(e);

    for (const e of this.enemies) {
      if (e.dead) continue;
      const dx = h.x - e.x;
      const dy = h.y - e.y;
      const d = Math.hypot(dx, dy) || 0.001;
      const nx = dx / d;
      const ny = dy / d;
      const slowed = this.time < e.slowUntil ? 1 - e.slowAmt : 1;

      if (this.time < e.fearUntil) {
        this.moveEnemy(e, -nx, -ny, e.speed * 1.15 * slowed, dt);
        e.facing = Math.atan2(-ny, -nx);
      } else {
        switch (e.kind) {
          case 'cultist':
            this.aiCultist(e, d, nx, ny, slowed, dt);
            break;
          case 'bolter':
            this.aiBolter(e, d, nx, ny, slowed, dt);
            break;
          case 'berserker':
            this.aiBerserker(e, d, nx, ny, slowed, dt);
            break;
          case 'kakophoni':
            this.aiKakophoni(e, d, nx, ny, slowed, dt);
            break;
          case 'terminator':
            this.aiTerminator(e, d, nx, ny, slowed, dt);
            break;
          case 'eidolon':
            this.aiEidolon(e, d, nx, ny, slowed, dt);
            break;
        }
      }

      if (e.state !== 'dash') this.separate(e);
      this.pushOutOfPillars(e, e.id % 2 === 0 ? 1 : -1);
      const p = this.clampToArena(e.x, e.y, e.r, false);
      e.x = p.x;
      e.y = p.y;
    }
  }

  private moveEnemy(e: Enemy, nx: number, ny: number, speed: number, dt: number): void {
    e.x += nx * speed * dt;
    e.y += ny * speed * dt;
  }

  private heroInTouch(e: Enemy, d: number, extra: number): boolean {
    return !this.hero.leap && d <= this.hero.r + e.r + extra;
  }

  private aiCultist(e: Enemy, d: number, nx: number, ny: number, slowed: number, dt: number): void {
    const a = ATK.cultist;
    e.facing = Math.atan2(ny, nx);
    if (this.heroInTouch(e, d, a.range)) {
      e.cd -= dt;
      if (e.cd <= 0) {
        e.cd = a.every;
        this.damageHero(a.dmg * e.power, 'phys', e.x, e.y);
      }
    } else {
      e.cd = Math.min(e.cd, 0.4);
      this.moveEnemy(e, nx, ny, e.speed * slowed, dt);
    }
  }

  private aiBolter(e: Enemy, d: number, nx: number, ny: number, slowed: number, dt: number): void {
    const a = ATK.bolter;
    if (e.state === 'windup') {
      e.t -= dt;
      if (e.t <= 0) {
        e.state = 'burst';
        e.shotsLeft = a.shots;
        e.t = 0;
      }
      return;
    }
    if (e.state === 'burst') {
      e.t -= dt;
      if (e.t <= 0) {
        const spread = this.rng.range(-0.05, 0.05);
        const ang = Math.atan2(e.ay, e.ax) + spread;
        const shot: Shot = {
          id: this.nextId++,
          x: e.x + e.ax * (e.r + 6),
          y: e.y + e.ay * (e.r + 6),
          vx: Math.cos(ang) * a.speed,
          vy: Math.sin(ang) * a.speed,
          dmg: a.dmg * e.power,
          life: 2.2,
          dead: false,
        };
        this.shots.push(shot);
        this.events.emit('shot', { shot });
        e.shotsLeft--;
        e.t = a.gap;
        if (e.shotsLeft <= 0) {
          e.state = 'move';
          e.cd = a.every * this.rng.range(0.85, 1.15);
        }
      }
      return;
    }
    e.facing = Math.atan2(ny, nx);
    if (d > a.keepMax) this.moveEnemy(e, nx, ny, e.speed * slowed, dt);
    else if (d < a.keepMin) this.moveEnemy(e, -nx, -ny, e.speed * 0.7 * slowed, dt);
    e.cd -= dt;
    if (e.cd <= 0 && d < a.keepMax + 80 && !this.hero.leap) {
      e.state = 'windup';
      e.t = a.aim;
      e.ax = nx;
      e.ay = ny;
      this.addTele({ shape: 'line', x: e.x, y: e.y, angle: Math.atan2(ny, nx), size: 520, half: 5, dur: a.aim, dmg: 0, push: 0, owner: e });
    }
  }

  private aiBerserker(e: Enemy, d: number, nx: number, ny: number, slowed: number, dt: number): void {
    const a = ATK.berserker;
    if (e.state === 'windup') {
      e.t -= dt;
      if (e.t <= 0) {
        e.state = 'dash';
        e.t = a.dashTime;
        e.hitDone = false;
      }
      return;
    }
    if (e.state === 'dash') {
      this.moveEnemy(e, e.ax, e.ay, a.dashSpeed * slowed, dt);
      if (!e.hitDone && this.heroInTouch(e, d, 6)) {
        e.hitDone = true;
        this.damageHero(a.dashDmg * e.power, 'phys', e.x, e.y);
      }
      e.t -= dt;
      if (e.t <= 0) {
        e.state = 'rest';
        e.t = a.rest;
      }
      return;
    }
    if (e.state === 'rest') {
      e.t -= dt;
      if (e.t <= 0) {
        e.state = 'move';
        e.cd = a.every * this.rng.range(0.8, 1.2);
      }
      return;
    }
    e.facing = Math.atan2(ny, nx);
    e.cd -= dt;
    if (this.heroInTouch(e, d, HERO_TOUCH)) {
      e.t -= dt;
      if (e.t <= 0) {
        e.t = 0.9;
        this.damageHero(a.touch * e.power, 'phys', e.x, e.y);
      }
    } else {
      this.moveEnemy(e, nx, ny, e.speed * slowed, dt);
      if (e.cd <= 0 && d < a.trigger && d > 110 && !this.hero.leap) {
        e.state = 'windup';
        e.t = a.windup;
        e.ax = nx;
        e.ay = ny;
        this.addTele({
          shape: 'line', x: e.x, y: e.y, angle: Math.atan2(ny, nx),
          size: a.dashSpeed * a.dashTime + e.r, half: e.r + 4, dur: a.windup, dmg: 0, push: 0, owner: e,
        });
      }
    }
  }

  private aiKakophoni(e: Enemy, d: number, nx: number, ny: number, slowed: number, dt: number): void {
    const a = ATK.kakophoni;
    if (e.state === 'windup') {
      e.t -= dt;
      if (e.t <= 0) {
        e.state = 'move';
        e.cd = a.every * this.rng.range(0.85, 1.15);
      }
      return;
    }
    e.facing = Math.atan2(ny, nx);
    if (d > a.keep) this.moveEnemy(e, nx, ny, e.speed * slowed, dt);
    e.cd -= dt;
    if (e.cd <= 0 && d < a.range - 30 && !this.hero.leap) {
      e.state = 'windup';
      e.t = a.windup;
      this.addTele({
        shape: 'cone', x: e.x, y: e.y, angle: Math.atan2(ny, nx),
        size: a.range, half: a.half, dur: a.windup, dmg: a.dmg * e.power, push: 0, owner: e,
      });
    }
  }

  private aiTerminator(e: Enemy, d: number, nx: number, ny: number, slowed: number, dt: number): void {
    const a = ATK.terminator;
    if (e.state === 'windup') {
      e.t -= dt;
      if (e.t <= 0) {
        e.state = 'move';
        e.cd = a.every;
      }
      return;
    }
    e.facing = Math.atan2(ny, nx);
    e.cd -= dt;
    if (d > this.hero.r + e.r + 4) this.moveEnemy(e, nx, ny, e.speed * slowed, dt);
    if (e.cd <= 0 && d < a.trigger + this.hero.r && !this.hero.leap) {
      e.state = 'windup';
      e.t = a.windup;
      this.addTele({
        shape: 'circle', x: e.x, y: e.y, angle: 0,
        size: a.radius, half: 0, dur: a.windup, dmg: a.dmg * e.power, push: 0, owner: e,
      });
    }
  }

  private aiEidolon(e: Enemy, d: number, nx: number, ny: number, slowed: number, dt: number): void {
    const a = ATK.eidolon;

    // Свита на 66% и 33% здоровья.
    const frac = e.hp / e.maxHp;
    if ((e.summons === 0 && frac < 0.66) || (e.summons === 1 && frac < 0.33)) {
      e.summons++;
      for (let i = 0; i < 3; i++) this.spawnNear('berserker', e.x, e.y, 150);
      for (let i = 0; i < 6; i++) this.spawnNear('cultist', e.x, e.y, 190);
      this.events.emit('captainRoar', { enemy: e });
    }

    if (e.state === 'windup') {
      e.t -= dt;
      if (e.t <= 0) {
        if (e.pending === 'dash') {
          e.state = 'dash';
          e.t = a.dashLen / a.dashSpeed;
          e.hitDone = false;
        } else {
          e.state = 'move';
          e.cd = a.pause;
        }
        e.pending = '';
      }
      return;
    }
    if (e.state === 'dash') {
      this.moveEnemy(e, e.ax, e.ay, a.dashSpeed, dt);
      if (!e.hitDone && this.heroInTouch(e, d, a.dashWidth - e.r + 8)) {
        e.hitDone = true;
        this.damageHero(a.dashDmg * e.power, 'phys', e.x, e.y);
        this.hero.kx += e.ax * 380;
        this.hero.ky += e.ay * 380;
      }
      e.t -= dt;
      if (e.t <= 0) {
        // Рывок кончается ударом молота о землю.
        e.state = 'windup';
        e.pending = 'slam';
        e.t = a.slamWindup;
        this.addTele({
          shape: 'circle', x: e.x, y: e.y, angle: 0,
          size: a.slamRadius, half: 0, dur: a.slamWindup, dmg: a.slamDmg * e.power, push: 0, owner: e,
        });
      }
      return;
    }

    e.facing = Math.atan2(ny, nx);
    if (d > this.hero.r + e.r + 20) this.moveEnemy(e, nx, ny, e.speed * slowed, dt);
    e.cd -= dt;
    if (e.cd > 0 || this.hero.leap) return;

    const ang = Math.atan2(ny, nx);
    e.state = 'windup';
    if (d < a.swingRadius - 10) {
      e.pending = 'swing';
      e.t = a.swingWindup;
      this.addTele({
        shape: 'circle', x: e.x, y: e.y, angle: 0,
        size: a.swingRadius, half: 0, dur: a.swingWindup, dmg: a.swingDmg * e.power, push: 0, owner: e,
      });
    } else if (d < a.screamRange - 60 && this.rng.chance(0.55)) {
      e.pending = 'scream';
      e.t = a.screamWindup;
      this.addTele({
        shape: 'cone', x: e.x, y: e.y, angle: ang,
        size: a.screamRange, half: a.screamHalf, dur: a.screamWindup, dmg: a.screamDmg * e.power, push: a.screamPush, owner: e,
      });
    } else {
      e.pending = 'dash';
      e.t = a.dashWindup;
      e.ax = nx;
      e.ay = ny;
      this.addTele({
        shape: 'line', x: e.x, y: e.y, angle: ang,
        size: a.dashLen + e.r, half: a.dashWidth, dur: a.dashWindup, dmg: 0, push: 0, owner: e,
      });
    }
  }

  /** Враги не слипаются в одну точку и не стоят внутри героя. */
  private separate(e: Enemy): void {
    let px = 0;
    let py = 0;
    this.grid.query(e.x, e.y, e.r + 36, (o) => {
      if (o === e || o.dead) return;
      const dx = e.x - o.x;
      const dy = e.y - o.y;
      const min = e.r + o.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min) return;
      const d = Math.sqrt(d2) || 0.01;
      // Тяжёлых толкать труднее.
      const share = o.r / (e.r + o.r);
      const push = (min - d) * share * 0.6;
      px += (dx / d) * push;
      py += (dy / d) * push;
    });
    e.x += px;
    e.y += py;

    const h = this.hero;
    if (!h.leap) {
      const dx = e.x - h.x;
      const dy = e.y - h.y;
      const min = e.r + h.r - 4;
      const d2 = dx * dx + dy * dy;
      if (d2 < min * min) {
        const d = Math.sqrt(d2) || 0.01;
        e.x = h.x + (dx / d) * min;
        e.y = h.y + (dy / d) * min;
      }
    }
  }

  private pushOutOfPillars(o: { x: number; y: number; r: number }, side: number): void {
    for (const p of this.pillars) {
      const dx = o.x - p.x;
      const dy = o.y - p.y;
      const min = o.r + p.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2) || 0.01;
      const nx = dx / d;
      const ny = dy / d;
      const over = min - d;
      // Выталкиваем наружу и чуть вбок, чтобы обходить колонну, а не упираться в неё.
      o.x = p.x + nx * min - ny * over * 0.6 * side;
      o.y = p.y + ny * min + nx * over * 0.6 * side;
    }
  }

  clampToArena(x: number, y: number, r: number, pillars = true): { x: number; y: number } {
    const o = { x, y, r };
    if (pillars) this.pushOutOfPillars(o, 0);
    o.x = clamp(o.x, ARENA.wall + r, ARENA.width - ARENA.wall - r);
    o.y = clamp(o.y, ARENA.wall + r, ARENA.height - ARENA.wall - r);
    return o;
  }

  // ───────────────────────── зоны атак, снаряды, сферы ─────────────────────────

  private addTele(t: Omit<Telegraph, 'id' | 't' | 'cancelled'>): Telegraph {
    const tele: Telegraph = { ...t, id: this.nextId++, t: 0, cancelled: false };
    this.teles.push(tele);
    this.events.emit('teleStart', { tele });
    return tele;
  }

  heroInside(t: Telegraph): boolean {
    const h = this.hero;
    const dx = h.x - t.x;
    const dy = h.y - t.y;
    if (t.shape === 'circle') {
      const reach = t.size + h.r * 0.5;
      return dx * dx + dy * dy <= reach * reach;
    }
    if (t.shape === 'cone') {
      const reach = t.size + h.r * 0.5;
      const d2 = dx * dx + dy * dy;
      if (d2 > reach * reach) return false;
      if (d2 < (h.r + 20) ** 2) return true;
      return Math.abs(angleDiff(Math.atan2(dy, dx), t.angle)) <= t.half + 0.06;
    }
    const cos = Math.cos(t.angle);
    const sin = Math.sin(t.angle);
    const along = dx * cos + dy * sin;
    const across = -dx * sin + dy * cos;
    return along >= -h.r && along <= t.size + h.r && Math.abs(across) <= t.half + h.r * 0.6;
  }

  private stepTelegraphs(dt: number): void {
    for (const t of this.teles) {
      if (t.cancelled) continue;
      t.t += dt;
      if (t.t < t.dur) continue;
      t.cancelled = true;
      let hitHero = false;
      if (t.dmg > 0 && !this.hero.dead && this.heroInside(t)) {
        hitHero = this.damageHero(t.dmg, 'phys', t.x, t.y);
        if (hitHero && t.push > 0) {
          const dx = this.hero.x - t.x;
          const dy = this.hero.y - t.y;
          const d = Math.hypot(dx, dy) || 1;
          this.hero.kx += (dx / d) * t.push;
          this.hero.ky += (dy / d) * t.push;
        }
      }
      this.events.emit('teleFire', { tele: t, hitHero });
    }
  }

  private stepShots(dt: number): void {
    const h = this.hero;
    for (const s of this.shots) {
      if (s.dead) continue;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;
      if (s.life <= 0 || s.x < ARENA.wall || s.y < ARENA.wall || s.x > ARENA.width - ARENA.wall || s.y > ARENA.height - ARENA.wall) {
        s.dead = true;
        continue;
      }
      for (const p of this.pillars) {
        if (dist2(s.x, s.y, p.x, p.y) < p.r * p.r) {
          s.dead = true;
          break;
        }
      }
      if (s.dead) continue;
      if (!h.dead && !h.leap && dist2(s.x, s.y, h.x, h.y) < (h.r + 5) ** 2) {
        s.dead = true;
        this.damageHero(s.dmg, 'phys', s.x - s.vx, s.y - s.vy);
      }
    }
  }

  private stepZones(dt: number): void {
    const pool = KHARN_NUM.pool;
    for (const z of this.zones) {
      if (this.time >= z.until) continue;
      z.tick -= dt;
      const tick = z.tick <= 0;
      if (tick) z.tick = 0.5;
      for (const e of this.enemies) {
        if (e.dead) continue;
        const reach = z.r + e.r;
        if (dist2(e.x, e.y, z.x, z.y) > reach * reach) continue;
        this.slow(e, pool.slow, 0.3);
        if (tick) this.damageEnemy(e, pool.dps * 0.5, 'pure');
      }
    }
  }

  private stepOrbs(dt: number): void {
    const h = this.hero;
    if (h.dead) return;
    const magnet = 150;
    for (const o of this.orbs) {
      if (o.dead) continue;
      const dx = h.x - o.x;
      const dy = h.y - o.y;
      const d2 = dx * dx + dy * dy;
      if (o.pull === 0 && (d2 < magnet * magnet || this.phase === 'break')) o.pull = 260;
      if (o.pull > 0) {
        const d = Math.sqrt(d2) || 0.01;
        o.pull += 1500 * dt;
        const stepLen = Math.min(d, o.pull * dt);
        o.x += (dx / d) * stepLen;
        o.y += (dy / d) * stepLen;
        if (d - stepLen < h.r) {
          o.dead = true;
          this.events.emit('pickup', { xp: o.xp });
          this.gainXp(o.xp);
        }
      }
    }
  }

  private sweep(): void {
    compact(this.enemies);
    compact(this.shots);
    compact(this.orbs);
    for (let i = this.teles.length - 1; i >= 0; i--) if (this.teles[i].cancelled) this.teles.splice(i, 1);
    for (let i = this.zones.length - 1; i >= 0; i--) if (this.time >= this.zones[i].until) this.zones.splice(i, 1);
  }
}

function compact<T extends { dead: boolean }>(list: T[]): void {
  let w = 0;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item.dead) list[w++] = item;
  }
  list.length = w;
}
