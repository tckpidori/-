import { Emitter } from '../core/events';
import { Grid } from '../core/grid';
import { Rng, TAU, angleDiff, clamp, dist2 } from '../core/math';
import { ATK, ENEMIES, type EnemyDef, type EnemyKind } from '../data/enemies';
import {
  ABILITY_SLOTS,
  HEROES,
  MAX_LEVEL,
  cooldownAt,
  heroClasses,
  xpForLevel,
  type AbilitySlot,
  type HeroClass,
  type DamageType,
  type HeroDef,
  type HeroId,
  type TalentDef,
} from '../data/heroes';
import { ITEMS, ITEM_SLOTS, REROLL_PRICE, SHOP_IDS, STIM_PRICE, itemFits, itemTier, type ItemId } from '../data/items';
import { BASE_LIVES, DIFFICULTIES, LIFE_PRICE, NO_META, type MetaBonus } from '../data/meta';
import { PACT_IDS, PACT_NUM, type PactId } from '../data/pacts';
import { relicsOf, type RelicId } from '../data/relics';
import { PASSIVES, PASSIVE_IDS, PASSIVE_PRICE, PASSIVE_SLOTS, type PassiveId } from '../data/passives';
import { ARENA, MAX_ALIVE, PILLARS, roundDef, type RoundDef } from '../data/rounds';
import { KITS } from './kits';

/** Все сборки. */
const SHOP_RECIPES = (Object.keys(ITEMS) as ItemId[]).filter((id) => ITEMS[id].recipe);

/**
 * Симуляция боя без графики. Экран только читает это состояние и слушает события,
 * поэтому тот же код играет бот в тестах баланса.
 */

export type { DamageType };
/** Откуда урон: от этого зависит, какие усиления на него действуют. */
export type DamageSrc = 'attack' | 'ability' | 'item' | 'ally' | 'dot' | 'fire';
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
  warpRes: number;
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
  pending: '' | 'swing' | 'scream' | 'dash' | 'slam' | 'nova' | 'guard' | 'whip' | 'dance' | 'dance2';
  /** Сколько раз капитан уже звал свиту. */
  summons: number;
  slowUntil: number;
  slowAmt: number;
  fearUntil: number;
  stunUntil: number;
  /** Действует вдвое медленнее. */
  dazeUntil: number;
  /** Получает больше урона от всего. */
  vulnUntil: number;
  vulnAmt: number;
  markUntil: number;
  shredUntil: number;
  shredAmt: number;
  burnUntil: number;
  burnDps: number;
  bleedUntil: number;
  bleedDps: number;
  dotT: number;
  /** Скорость отбрасывания. */
  kx: number;
  ky: number;
  /** Второй таймер: очередь терминатора, стойка Люция. */
  cd2: number;
  /** Пока действует стойка, урон по врагу почти гасится. */
  guardUntil: number;
  /** Капитан в ярости: бьёт чаще. */
  rage: boolean;
  /** Капитан уже вставал второй раз. */
  encore?: boolean;
  /** До какого времени отмечен «Оком Корвидов». */
  corvid?: number;
  /** Под аурой Тёмного апостола бегает быстрее. */
  hasteUntil: number;
  /** Смертник уже взорвался. */
  spent?: boolean;
  /** Момент последней атаки — для картинки удара. */
  atkAt: number;
  /** Момент последнего попадания — для вспышки на экране. */
  hitAt: number;
  /** Когда последний раз задела пси-сфера «Кольца Тзинча». */
  orbAt?: number;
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
  type?: DamageType;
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

/** Снаряд героя или его союзника. */
export interface HeroShot {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dmg: number;
  type: DamageType;
  /** attack — это атака героя, на неё действуют предметы и пассивки. */
  src: DamageSrc;
  crit: boolean;
  strike: number;
  /** Сколько ещё врагов пробьёт. */
  pierce: number;
  hit: number[];
  life: number;
  dead: boolean;
}

export type AllyKind = 'ghost' | 'rubric' | 'wolf' | 'turret' | 'tarantul' | 'justaerin' | 'castellax';

/** Союзник. Враги его не трогают: это призраки, пустые доспехи и постройки. */
export interface Ally {
  id: number;
  kind: AllyKind;
  x: number;
  y: number;
  r: number;
  facing: number;
  until: number;
  /** Доля урона атаки героя. */
  scale: number;
  type: DamageType;
  range: number;
  interval: number;
  cd: number;
  speed: number;
  shotSpeed: number;
  attackAt: number;
  bornAt: number;
  dead: boolean;
}

export interface Orb {
  id: number;
  x: number;
  y: number;
  xp: number;
  /** Аптечка: лечит долю ОЗ вместо опыта. */
  heal: number;
  /** Скорость полёта к герою; 0 — лежит. */
  pull: number;
  dead: boolean;
}

export type ZoneKind = 'pool' | 'fire' | 'banner' | 'rift' | 'mine';

export interface Zone {
  id: number;
  kind: ZoneKind;
  x: number;
  y: number;
  r: number;
  until: number;
  /** Для мины — сколько ещё взводится. */
  tick: number;
  /** Для мины — урон взрыва. */
  dps: number;
  slow: number;
  /** Мина: радиус взрыва и оглушение. */
  blast?: number;
  stun?: number;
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

export interface Leap {
  /** jump — прыжок «Прыжкового ранца», не способность. */
  kind: 'leap' | 'dash' | 'jump';
  slot: AbilitySlot;
  t: number;
  dur: number;
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  level: number;
  power: number;
  hit: Set<number>;
}

/** Слагаемые характеристик: предметы, пассивки и способности правят их каждый шаг. */
export interface Mods {
  hp: number;
  hpMult: number;
  armor: number;
  armorMult: number;
  /** Урон атаки. От него считаются и способности. */
  dmg: number;
  atkMult: number;
  /** Множитель только обычных ударов. */
  strike: number;
  /** Множитель интервала между ударами. */
  interval: number;
  haste: number;
  speed: number;
  crit: number;
  /** Сила способностей, доля. */
  power: number;
  cdr: number;
  /** Множитель всего урона. */
  dmgMult: number;
  heal: number;
  pickup: number;
  regen: number;
  evasion: number;
  warpRes: number;
  /** Дальность атаки. */
  range: number;
}

export interface Hero {
  def: HeroDef;
  x: number;
  y: number;
  r: number;
  hp: number;
  maxHp: number;
  facing: number;
  moving: boolean;
  level: number;
  xp: number;
  xpNext: number;
  points: number;
  abilities: Record<AbilitySlot, AbilityState>;
  talents: Set<string>;
  // Растут с уровнем.
  baseHp: number;
  baseArmor: number;
  baseDamage: number;
  // Пересчитываются каждый шаг из базы, предметов и пассивок.
  armor: number;
  damage: number;
  strike: number;
  interval: number;
  haste: number;
  speed: number;
  critChance: number;
  power: number;
  cdr: number;
  dmgMult: number;
  healMult: number;
  pickup: number;
  regen: number;
  evasion: number;
  warpRes: number;
  range: number;
  /** Время до следующей атаки. */
  atkCd: number;
  /** Остаток замаха; меньше 0 — замаха нет. */
  swing: number;
  swingDur: number;
  swingAngle: number;
  /** Прыжок или рывок: в это время героя нельзя задеть. */
  leap: Leap | null;
  /** Скорость отбрасывания. */
  kx: number;
  ky: number;
  hurtAt: number;
  shield: number;
  invulnUntil: number;
  /** Секунд стоит на месте и секунд бежит без остановки. */
  stillT: number;
  runT: number;
  passives: { id: PassiveId; level: number }[];
  items: ItemId[];
  gold: number;
  /** Жизни: при смерти апотекарий поднимает героя, пока они есть. */
  lives: number;
  /** Реликвии — трофеи капитанов, меняют способности. */
  relics: RelicId[];
  /** Сделки Вольного торговца: выгода и цена разом. */
  pacts: PactId[];
  /** Счётчики и таймеры способностей, пассивок и предметов. */
  v: Record<string, number>;
  dead: boolean;
}

export type RoundPhase = 'setup' | 'fight' | 'cleanup' | 'break' | 'camp' | 'over';

/** Пленник посреди арены: постой рядом, чтобы освободить. */
export interface Prisoner {
  id: number;
  x: number;
  y: number;
  /** 0..1 — сколько осталось до освобождения. */
  progress: number;
}

export type RewardOption =
  | { kind: 'relic'; id: RelicId }
  | { kind: 'item'; id: ItemId }
  | { kind: 'gold'; amount: number }
  | { kind: 'xp' };

/** Награда на выбор: трофей капитана или благодарность спасённого. */
export interface RewardOffer {
  kind: 'trophy' | 'rescue';
  options: RewardOption[];
}

/** Лагерь между раундами: лавки без таймера. */
export interface CampState {
  /** Товары Арсенала; null — уже куплено. */
  arsenal: (ItemId | null)[];
  rerollPrice: number;
  /** Апотекарион; null — в этом лагере его нет. */
  apothecary: { healed: boolean; stim: '' | 'haste' | 'armor' } | null;
  /** Лавка улучшений; null — в этом лагере её нет. */
  upgrades: { id: PassiveId; taken: boolean }[] | null;
  reward: number;
  next: RoundDef;
  /** Награды на выбор, которые ждут в лагере. */
  rewards: RewardOffer[];
  /** Вольный торговец: три сделки, взять можно одну. null — в этот лагерь он не зашёл. */
  trader: { offers: PactId[]; taken: boolean } | null;
}

export interface Fx {
  kind:
    | 'spin' | 'land' | 'roar' | 'dash' | 'howl' | 'counter' | 'parry' | 'banner' | 'blink' | 'lane' | 'cone'
    | 'gaze' | 'rubric' | 'bolt' | 'nova' | 'grenade' | 'laser' | 'ignite' | 'block' | 'summon' | 'guard'
    | 'crescent' | 'cleave' | 'bash' | 'twin' | 'jump' | 'spear' | 'halo' | 'refresh' | 'rift' | 'whirl' | 'burst' | 'revive' | 'free'
    | 'fist' | 'boom' | 'pulse' | 'split' | 'mine';
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  r?: number;
  angle?: number;
}

export interface WorldEvents extends Record<string, unknown> {
  spawn: { enemy: Enemy };
  /** Враг убран с поля. silent — без эффектов смерти. */
  kill: { enemy: Enemy; silent: boolean };
  hit: { enemy: Enemy; amount: number; crit: boolean; lethal: boolean; type: DamageType; src: DamageSrc };
  swingStart: { angle: number; dur: number };
  heroAttack: { angle: number; crit: boolean; hits: number; ranged: boolean };
  heroHurt: { amount: number; x: number; y: number; type: DamageType };
  heal: { amount: number };
  cast: { slot: AbilitySlot; x: number; y: number };
  fx: Fx;
  rageEnd: { healed: number };
  levelUp: { level: number };
  pickup: { xp: number };
  shot: { shot: Shot };
  heroShot: { shot: HeroShot };
  ally: { ally: Ally };
  allyGone: { ally: Ally };
  teleStart: { tele: Telegraph };
  teleFire: { tele: Telegraph; hitHero: boolean };
  round: { index: number; def: RoundDef };
  roundEnd: { index: number; reward: number };
  camp: { camp: CampState };
  squad: { label: string };
  captainSpawn: { enemy: Enemy };
  captainRoar: { enemy: Enemy };
  captainDead: { enemy: Enemy };
  talent: { options: [TalentDef, TalentDef] };
  gameOver: { time: number };
  revive: { lives: number };
  prisonerSpawn: { prisoner: Prisoner };
  prisonerFreed: { prisoner: Prisoner };
  prisonerLost: { prisoner: Prisoner };
  captainEncore: { enemy: Enemy };
  /** Сделка с торговцем. won — как легли кости. */
  pact: { id: PactId; won?: boolean };
}

export interface MoveInput {
  /** Вектор стика, длина до 1. */
  mx: number;
  my: number;
}

/** Набор способностей героя. Живёт в kits.ts. */
export interface Kit {
  cast(w: World, slot: AbilitySlot, lvl: number, aim: Aim | undefined, power: number): void;
  /** Короткая подпись врождённой способности для шапки. */
  label(w: World): string;
  stats?(w: World, m: Mods): void;
  canCast?(w: World, slot: AbilitySlot): boolean;
  afterCast?(w: World, slot: AbilitySlot, lvl: number, aim: Aim | undefined): void;
  leapHit?(w: World, e: Enemy, leap: Leap): void;
  leapEnd?(w: World, leap: Leap): void;
  dmgMult?(w: World, e: Enemy, src: DamageSrc): number;
  /** Перед ударом по герою. true — удар отбит. */
  block?(w: World, fromX: number, fromY: number): boolean;
  hurt?(w: World, fromX: number, fromY: number): void;
  /** Смертельный удар. true — герой остаётся с 1 ОЗ. */
  lethal?(w: World): boolean;
  attackDone?(w: World, hits: number): void;
  /** Враг убит (с эффектами). */
  kill?(w: World, e: Enemy): void;
  step?(w: World, dt: number): void;
  /** Во сколько раз быстрее бьёт союзник. */
  allyHaste?(w: World, a: Ally): number;
}

const HERO_TOUCH = 10;

export class World {
  readonly events = new Emitter<WorldEvents>();
  readonly rng: Rng;
  readonly hero: Hero;
  readonly kit: Kit;
  /** Ближний бой, стрелок, псайкер: от этого зависят товары и пассивки. */
  readonly classes: HeroClass[];
  readonly enemies: Enemy[] = [];
  readonly teles: Telegraph[] = [];
  readonly shots: Shot[] = [];
  readonly heroShots: HeroShot[] = [];
  readonly allies: Ally[] = [];
  readonly orbs: Orb[] = [];
  readonly zones: Zone[] = [];
  readonly pillars = PILLARS;
  /** Бонусы Реликвария и уровень сложности забега. */
  readonly meta: MetaBonus;
  readonly difficulty: number;
  /** Пленник, которого можно освободить в этом раунде. */
  prisoner: Prisoner | null = null;
  /** Сколько пленных спасено с прошлого лагеря. */
  rescued = 0;
  private prisonerDone = false;
  /** Вещи героя вместе с частями сборок. */
  private owned = new Set<ItemId>();

  time = 0;
  roundIndex = -1;
  roundTime = 0;
  phase: RoundPhase = 'setup';
  breakLeft = 2.5;
  captain: Enemy | null = null;
  pendingTalent: [TalentDef, TalentDef] | null = null;
  /** Три пассивки на выбор перед первым боем. */
  passiveOffer: PassiveId[] = [];
  camp: CampState | null = null;

  stats = {
    kills: 0,
    dealt: 0,
    taken: 0,
    healed: 0,
    captainKilled: false,
    captains: 0,
    rescued: 0,
    byType: { phys: 0, warp: 0, pure: 0 } as Record<DamageType, number>,
  };

  private nextId = 1;
  private budget = 0;
  private nextKind: EnemyKind = 'cultist';
  private nextCost = 5;
  private squadsDone = 0;
  private cleanupT = 0;
  private grid = new Grid<Enemy>(72);
  private queued: { at: number; slot: AbilitySlot; lvl: number; aim: Aim | undefined; power: number }[] = [];
  private delayed: { at: number; x: number; y: number; r: number; dmg: number }[] = [];

  constructor(seed = 1, heroId: HeroId = 'kharn', opts: { meta?: MetaBonus; difficulty?: number } = {}) {
    this.rng = new Rng(seed);
    this.meta = opts.meta ?? NO_META;
    this.difficulty = clamp(Math.floor(opts.difficulty ?? 0), 0, DIFFICULTIES.length - 1);
    const def = HEROES[heroId];
    this.kit = KITS[heroId] ?? KITS.kharn!;
    this.classes = heroClasses(def);
    const mk = (): AbilityState => ({ level: 0, cd: 0, cdMax: 1 });
    this.hero = {
      def,
      x: ARENA.width / 2,
      y: ARENA.height / 2 + 160,
      r: def.radius,
      hp: def.hp,
      maxHp: def.hp,
      facing: -Math.PI / 2,
      moving: false,
      level: 1,
      xp: 0,
      xpNext: xpForLevel(1),
      points: 1,
      abilities: { q: mk(), w: mk(), e: mk(), r: mk() },
      talents: new Set(),
      baseHp: def.hp,
      baseArmor: def.armor,
      baseDamage: def.damage,
      armor: def.armor,
      damage: def.damage,
      strike: 1,
      interval: 1,
      haste: 1,
      speed: def.speed,
      critChance: def.critChance,
      power: 0,
      cdr: 1,
      dmgMult: 1,
      healMult: 1,
      pickup: 150,
      regen: def.regen,
      evasion: 0,
      warpRes: def.warpRes,
      range: def.attackRange,
      atkCd: 0.3,
      swing: -1,
      swingDur: 0,
      swingAngle: 0,
      leap: null,
      kx: 0,
      ky: 0,
      hurtAt: -9,
      shield: 0,
      invulnUntil: -1,
      stillT: 0,
      runT: 0,
      passives: [],
      items: [],
      gold: this.meta.gold,
      lives: BASE_LIVES + this.meta.lives,
      relics: [],
      pacts: [],
      v: {},
      dead: false,
    };
    if (this.meta.starterItem) {
      const pool = SHOP_IDS.filter((id) => itemTier(id) === 2 && itemFits(id, this.classes) && ITEMS[id].for);
      if (pool.length > 0) this.hero.items.push(pool[this.rng.int(0, pool.length - 1)]);
    }
    this.recalc();
    this.passiveOffer = this.rollPassives(this.meta.passiveChoice);
  }

  // ───────────────────────── мелкие помощники ─────────────────────────

  /** Действует ли таймер из hero.v. */
  on(key: string): boolean {
    return this.time < (this.hero.v[key] ?? -1);
  }

  /** Уровень пассивки; 0 — её нет. */
  passive(id: PassiveId): number {
    for (const p of this.hero.passives) if (p.id === id) return p.level;
    return 0;
  }

  /** Число пассивки на её текущем уровне. */
  private pv(id: PassiveId, key: 'a' | 'b' = 'a'): number {
    const lvl = this.passive(id);
    const def = PASSIVES[id];
    return (def[key] ?? def.a)[lvl >= 2 ? 1 : 0];
  }

  /** Есть ли вещь — сама или внутри сборки. */
  has(id: ItemId): boolean {
    return this.owned.has(id);
  }

  relic(id: RelicId): boolean {
    return this.hero.relics.includes(id);
  }

  fx(fx: Fx): void {
    this.events.emit('fx', fx);
  }

  get raging(): boolean {
    return this.on('rageUntil');
  }

  get currentRound(): RoundDef | null {
    return this.roundIndex >= 0 ? roundDef(this.roundIndex) : null;
  }

  innateLabel(): string {
    return this.kit.label(this);
  }

  attackInterval(): number {
    const h = this.hero;
    return (h.def.attackInterval * h.interval) / h.haste;
  }

  /** Секунды до конца раунда; -1, если таймера нет. */
  roundLeft(): number {
    const def = this.currentRound;
    if (!def || this.phase !== 'fight' || def.duration <= 0 || !isFinite(def.duration)) return -1;
    return Math.max(0, def.duration - this.roundTime);
  }

  // ───────────────────────── характеристики ─────────────────────────

  /** Собирает характеристики героя из базы, предметов, пассивок и способностей. */
  recalc(): void {
    const h = this.hero;
    const v = h.v;
    const d = h.def;
    const m: Mods = {
      hp: h.baseHp, hpMult: 1, armor: h.baseArmor, armorMult: 1, dmg: h.baseDamage, atkMult: 1, strike: 1, interval: 1,
      haste: 1, speed: d.speed, crit: d.critChance, power: 0, cdr: 1, dmgMult: 1, heal: 1, pickup: d.shotSpeed ? 320 : 150,
      regen: d.regen, evasion: 0, warpRes: d.warpRes, range: d.attackRange,
    };
    this.owned.clear();
    for (const id of h.items) {
      this.owned.add(id);
      const r = ITEMS[id].recipe;
      if (r) for (const part of r) this.owned.add(part);
    }
    for (const id of this.owned) {
      switch (id) {
        case 'chainblade': m.dmg += 8; break;
        case 'bolts': m.haste += 0.1; break;
        case 'plate': m.armor += 4; break;
        case 'heart': m.hp += 150; if (this.on('heartUntil')) m.regen += 10; break;
        case 'larraman': m.regen += 2; break;
        case 'servos': m.speed *= 1.1; break;
        case 'auspex': m.pickup *= 1.25; break;
        case 'scope': m.crit += 0.08; break;
        case 'seal': m.armor += 3; break;
        case 'vox': m.cdr *= 0.92; if (this.on('voxUntil')) m.speed *= 1.15; break;
        case 'psi_hood': m.power += 0.1; break;
        case 'refractor': if (this.on('refrUntil')) m.haste += 0.1; break;
        case 'skull': m.pickup *= 1.1; break;
        case 'rosary': m.hp += 100; break;
        case 'eviscerator': m.dmg += 12; break;
        case 'thunder_hammer': m.dmg += 10; break;
        case 'chalice': m.dmg += 6; break;
        case 'storm_shield': m.hp += 200; break;
        case 'spiked_armor': m.armor += 3; break;
        case 'twin_blades': m.haste += 0.12; break;
        case 'jump_pack': m.speed *= 1.08; break;
        case 'crucible': m.hp += 150; break;
        case 'long_barrel': m.dmg += 10; m.range += 120; break;
        case 'arc_rifle': m.haste += 0.08; break;
        case 'kraken': m.dmg += 8; break;
        case 'cryo': m.hp += 150; break;
        case 'autoloader': m.haste += 0.1; break;
        case 'camo_cloak': m.haste += 0.12; m.evasion += 0.2; break;
        case 'grimoire': m.power += 0.15; break;
        case 'warp_core': m.cdr *= 0.8; m.hp += 100; break;
        case 'idol': m.power += 0.05; break;
        case 'spear': m.power += 0.05; break;
        case 'bloodstone': m.hp += 250; break;
        case 'tesseract': m.cdr *= 0.9; break;
        case 'iron_halo': m.armor += 3; break;
        case 'greaves': m.speed *= 1.12; m.dmg += 5; break;
        case 'standard': m.dmgMult *= 1.1; break;
        case 'exec_axe': m.dmg += 10; break;
        case 'bastion': m.armor += 4; m.hp += 150; break;
        case 'thunder_pack': m.dmg += 10; break;
        case 'exitus': m.dmg += 10; break;
        case 'hellfire': m.haste += 0.15; break;
        case 'stasis_arc': m.hp += 100; break;
        case 'prospero': m.power += 0.2; m.cdr *= 0.9; break;
        case 'eye_tzeentch': m.power += 0.1; break;
        case 'aegis': m.armor += 2; break;
        default: break;
      }
    }
    if (this.has('larraman') && this.time - h.hurtAt > 3) m.regen *= 3;
    m.dmgMult *= 1 + this.meta.dmg;
    m.hpMult *= 1 + this.meta.hp;
    m.crit += this.meta.crit;

    if (this.passive('run_gun')) m.haste += this.pv('run_gun') / 100;
    if (this.passive('trench') && h.stillT >= 1) {
      m.armorMult *= 1 + this.pv('trench') / 100;
      m.atkMult *= 1 + this.pv('trench', 'b') / 100;
    }
    if (this.passive('black_rage')) {
      m.heal *= 0.5;
      if (h.hp < h.maxHp * 0.5) m.dmgMult *= 1 + this.pv('black_rage') / 100;
    }
    if (this.passive('echo')) m.cdr *= 1.25;
    if (this.passive('executioner')) {
      m.interval *= 2;
      m.strike *= this.pv('executioner') / 100;
    }
    if (this.passive('wolves')) m.atkMult *= 0.8;
    if (this.passive('ascetic')) {
      const empty = ITEM_SLOTS - h.items.length;
      m.dmgMult *= 1 + (empty * this.pv('ascetic')) / 100;
      m.speed *= 1 + (empty * this.pv('ascetic', 'b')) / 100;
    }
    if (this.passive('bloodletting')) m.cdr *= 1 - this.pv('bloodletting') / 100;
    if (this.passive('armor_weapon')) m.hpMult *= 0.75;
    if (v.stimRound === this.roundIndex) {
      if (v.stimKind === 1) m.haste += 0.2;
      else m.armorMult *= 1.2;
    }

    for (const id of h.pacts) {
      switch (id) {
        case 'glass': m.dmgMult *= 1 + PACT_NUM.glass.dmg; m.hpMult *= 1 - PACT_NUM.glass.hp; break;
        case 'giant': m.hpMult *= 1 + PACT_NUM.giant.hp; m.range *= 1 + PACT_NUM.giant.range; m.speed *= 1 - PACT_NUM.giant.speed; break;
        case 'stims': m.speed *= 1 + PACT_NUM.stims.speed; m.haste += PACT_NUM.stims.haste; m.armor -= PACT_NUM.stims.armor; break;
        case 'whisper': m.power += PACT_NUM.whisper.power; m.warpRes -= PACT_NUM.whisper.warpRes; break;
        case 'overclock': m.cdr *= 1 - PACT_NUM.overclock.cdr; m.heal *= 1 - PACT_NUM.overclock.heal; break;
        case 'writ': m.dmgMult *= 1 - PACT_NUM.writ.dmg; break;
        default: break;
      }
    }

    this.kit.stats?.(this, m);

    const armor = m.armor * m.armorMult;
    if (this.passive('armor_weapon')) m.atkMult *= 1 + (armor * this.pv('armor_weapon')) / 100;

    h.armor = armor;
    h.damage = m.dmg * m.atkMult;
    h.strike = m.strike;
    h.interval = m.interval;
    h.haste = m.haste;
    h.speed = m.speed;
    h.critChance = m.crit;
    h.power = m.power;
    h.cdr = m.cdr;
    h.dmgMult = m.dmgMult;
    h.healMult = m.heal;
    h.pickup = m.pickup;
    h.regen = m.regen;
    h.evasion = m.evasion;
    h.warpRes = m.warpRes;
    h.range = m.range;
    const maxHp = Math.round(m.hp * m.hpMult);
    if (maxHp !== h.maxHp) {
      if (maxHp > h.maxHp && !h.dead) h.hp += maxHp - h.maxHp;
      h.maxHp = maxHp;
      if (h.hp > maxHp) h.hp = maxHp;
    }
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

  // ───────────────────────── пассивки ─────────────────────────

  /** Случайные пассивки: без уже взятых (кроме повышения) и без запрещённых герою. */
  private rollPassives(count: number, allowOwned = false): PassiveId[] {
    const h = this.hero;
    const pool = PASSIVE_IDS.filter((id) => {
      const def = PASSIVES[id];
      if (def.skip?.includes(h.def.id)) return false;
      if (def.for && !def.for.some((c) => this.classes.includes(c))) return false;
      const lvl = this.passive(id);
      return lvl === 0 || (allowOwned && lvl < 2);
    });
    const out: PassiveId[] = [];
    while (out.length < count && pool.length > 0) {
      out.push(pool.splice(this.rng.int(0, pool.length - 1), 1)[0]);
    }
    return out;
  }

  /** Выбор первой пассивки. После него начинается бой. */
  choosePassive(id: PassiveId): boolean {
    if (this.phase !== 'setup' || !this.passiveOffer.includes(id)) return false;
    this.addPassive(id);
    this.passiveOffer = [];
    this.phase = 'break';
    this.breakLeft = 2.5;
    return true;
  }

  private addPassive(id: PassiveId): void {
    const h = this.hero;
    const own = h.passives.find((p) => p.id === id);
    if (own) own.level = 2;
    else h.passives.push({ id, level: 1 });
    this.recalc();
  }

  // ───────────────────────── урон и лечение ─────────────────────────

  private armorCut(armor: number): number {
    const a = Math.max(0, armor);
    return (0.06 * a) / (1 + 0.06 * a);
  }

  damageEnemy(e: Enemy, base: number, type: DamageType, src: DamageSrc = 'ability', crit = false): number {
    if (e.dead || base <= 0) return 0;
    const h = this.hero;
    let mult = 1;
    if (src === 'attack' || src === 'ability' || src === 'item') mult *= h.dmgMult;
    if (src === 'ability') mult *= 1 + h.power;
    if (src === 'fire' && this.has('promethium')) mult *= this.has('inferno') ? 1.3 : 1.15;
    if (crit) mult *= h.def.critMult;
    if (crit && src === 'attack' && this.has('exitus')) mult *= 1.5;
    if (this.time < e.markUntil) mult *= 1.1;
    if (this.time < e.vulnUntil) mult *= 1 + e.vulnAmt;
    if (e.def.elite && this.has('auspex')) mult *= 1.15;
    mult *= this.kit.dmgMult?.(this, e, src) ?? 1;

    let cut = 0;
    if (type === 'phys') {
      const armor = e.armor - (this.time < e.shredUntil ? e.shredAmt : 0);
      // Огонь и болты «Кракен» пробивают половину брони.
      const half = src === 'fire' || (src === 'attack' && this.has('kraken'));
      cut = this.armorCut(half ? armor * 0.5 : armor);
    } else if (type === 'warp') {
      cut = e.warpRes;
    }
    let amount = Math.max(1, base * mult * (1 - cut));
    if (this.time < e.guardUntil) {
      amount = Math.max(1, amount * (1 - ATK.lucius.guardCut));
      if (src !== 'dot' && src !== 'fire') this.riposte(e);
    }
    // Гидра: пока живы двойники, настоящий почти не получает урона.
    if (e.kind === 'alpharius' && this.countKind('decoy') > 0) amount = Math.max(1, amount * (1 - ATK.alpharius.decoyGuard));
    e.hp -= amount;
    e.hitAt = this.time;
    this.stats.dealt += amount;
    this.stats.byType[type] += amount;
    h.v.dealtAcc = (h.v.dealtAcc ?? 0) + amount;
    if (src === 'attack') {
      let steal = 0;
      if (this.has('chalice')) steal += h.hp < h.maxHp * 0.35 ? 0.25 : 0.1;
      if (this.has('standard')) steal += 0.05;
      if (steal > 0) this.healHero(amount * steal);
      if (this.has('cryo')) this.slow(e, 0.3, 2);
    } else if (src === 'ability') {
      if (this.has('grimoire')) this.healHero(amount * 0.08);
      if (this.has('idol')) {
        e.vulnAmt = this.time < e.vulnUntil ? Math.max(e.vulnAmt, 0.15) : 0.15;
        e.vulnUntil = Math.max(e.vulnUntil, this.time + 4);
      }
    }
    if (e.hp <= 0 && e === this.captain && !e.encore && DIFFICULTIES[this.difficulty].encore) {
      // «Победа?..» — на высокой сложности капитан встаёт ещё раз, злее.
      e.encore = true;
      e.hp = e.maxHp * 0.6;
      e.rage = true;
      this.events.emit('captainEncore', { enemy: e });
    }
    const lethal = e.hp <= 0;
    this.events.emit('hit', { enemy: e, amount, crit, lethal, type, src });
    if (lethal) {
      if (src === 'attack' && this.has('exec_axe')) h.v.execReady = 1;
      this.killEnemy(e, false);
    }
    return amount;
  }

  private killEnemy(e: Enemy, silent: boolean): void {
    if (e.dead) return;
    e.dead = true;
    for (const t of this.teles) if (t.owner === e) t.cancelled = true;
    if (!silent) {
      this.stats.kills++;
      this.dropOrb(e.x, e.y, e.def.xp);
      // Аптечки: редко с обычных врагов, всегда с элиты.
      if (e.def.elite || this.rng.chance(0.04)) {
        this.orbs.push({ id: this.nextId++, x: e.x, y: e.y + 14, xp: 0, heal: e.def.elite ? 0.12 : 0.07, pull: 0, dead: false });
      }
      if (this.has('seal')) this.healHero(this.hero.maxHp * 0.015);
      if (this.passive('blood_feast')) {
        const healed = this.healHero((this.hero.maxHp * this.pv('blood_feast')) / 100);
        if (healed > 8) this.events.emit('heal', { amount: healed });
      }
      if (this.time < e.burnUntil && this.has('promethium')) {
        this.fx({ kind: 'ignite', x: e.x, y: e.y, r: 110 });
        for (const o of this.enemiesIn(e.x, e.y, 110)) this.burn(o, e.burnDps, 3);
      }
    }
    this.events.emit('kill', { enemy: e, silent });
    if (!silent) this.afterDeath(e);
    if (!silent) this.kit.kill?.(this, e);
    if (e === this.captain) {
      this.captain = null;
      this.stats.captainKilled = true;
      this.stats.captains++;
      this.events.emit('captainDead', { enemy: e });
      // Свита капитана гибнет вместе с ним.
      for (const other of this.enemies) if (!other.dead) this.killEnemy(other, false);
    }
  }

  /** Что враг оставляет после себя: отродье делится, заряд смертника рвётся среди своих. */
  private afterDeath(e: Enemy): void {
    if (e.kind === 'horror' || e.kind === 'horror_mid') {
      const child: EnemyKind = e.kind === 'horror' ? 'horror_mid' : 'horror_small';
      this.fx({ kind: 'split', x: e.x, y: e.y, r: e.r * 2.4 });
      for (let i = 0; i < 2; i++) {
        const c = this.spawnNear(child, e.x, e.y, e.r);
        c.cd = 0.7;
        this.push(c, e.x, e.y, 160);
      }
    } else if (e.kind === 'bomber' && !e.spent) {
      e.spent = true;
      const a = ATK.bomber;
      this.fx({ kind: 'boom', x: e.x, y: e.y, r: a.deathRadius });
      for (const o of this.enemiesIn(e.x, e.y, a.deathRadius)) this.damageEnemy(o, a.deathDmg * e.power, 'phys', 'dot');
    }
  }

  /** Сколько живых врагов такого вида. */
  countKind(kind: EnemyKind): number {
    let n = 0;
    for (const e of this.enemies) if (!e.dead && e.kind === kind) n++;
    return n;
  }

  healHero(amount: number): number {
    const h = this.hero;
    if (h.dead || amount <= 0) return 0;
    const real = Math.min(h.maxHp - h.hp, amount * h.healMult);
    if (real <= 0) return 0;
    h.hp += real;
    this.stats.healed += real;
    return real;
  }

  damageHero(amount: number, type: DamageType, fromX: number, fromY: number): boolean {
    const h = this.hero;
    if (h.dead || h.leap || this.time < h.invulnUntil) return false;
    if (this.kit.block?.(this, fromX, fromY)) {
      this.fx({ kind: 'parry', x: h.x, y: h.y });
      return false;
    }
    if (h.evasion > 0 && this.rng.chance(h.evasion)) {
      this.fx({ kind: 'block', x: h.x, y: h.y });
      return false;
    }
    if (this.has('void_shield') && !this.on('voidAt')) {
      h.v.voidAt = this.time + (this.has('aegis') ? 6 : 12);
      this.fx({ kind: 'block', x: h.x, y: h.y });
      return false;
    }
    if (type === 'warp' && this.has('psi_hood') && !this.on('hoodAt')) {
      h.v.hoodAt = this.time + 20;
      this.fx({ kind: 'block', x: h.x, y: h.y });
      return false;
    }
    const cut = type === 'phys' ? this.armorCut(h.armor) : type === 'warp' ? h.warpRes : 0;
    let real = Math.max(1, amount * (1 - cut));
    if (this.has('storm_shield')) real = Math.max(1, real - 18);
    if (this.on('haloUntil')) real *= 0.5;
    if (this.has('plate') && !this.on('plateAt')) {
      h.v.plateAt = this.time + 6;
      real *= 0.5;
    }
    if (this.has('refractor') && this.rng.chance(0.15)) {
      real = Math.max(0, real - 40);
      h.v.refrUntil = this.time + 2;
      this.fx({ kind: 'block', x: h.x, y: h.y });
      if (real <= 0) return false;
    }
    if (h.shield > 0) {
      const soak = Math.min(h.shield, real);
      h.shield -= soak;
      real -= soak;
      if (real <= 0) return false;
    }
    h.hp -= real;
    h.hurtAt = this.time;
    this.stats.taken += real;
    if (this.has('spiked_armor')) {
      const e = this.attackerAt(fromX, fromY);
      if (e) {
        if (this.has('bastion')) this.stun(e, 0.4);
        this.damageEnemy(e, real * 0.35, 'pure', 'item');
      }
    }
    if (this.has('iron_halo') && h.hp > 0 && h.hp < h.maxHp * 0.5 && !this.on('haloAt')) {
      h.v.haloAt = this.time + 30;
      h.v.haloUntil = this.time + 4;
      h.kx = h.ky = 0;
      this.fx({ kind: 'halo', x: h.x, y: h.y, r: 150 });
    }
    if (h.hp <= 0 && this.kit.lethal?.(this)) h.hp = 1;
    if (h.hp <= 0 && this.has('rosary') && h.v.rosaryRound !== this.roundIndex) {
      h.v.rosaryRound = this.roundIndex;
      h.hp = 1;
      h.shield = 200;
      this.fx({ kind: 'block', x: h.x, y: h.y });
    }
    this.events.emit('heroHurt', { amount: real, x: fromX, y: fromY, type });
    this.kit.hurt?.(this, fromX, fromY);
    if (h.hp <= 0) {
      h.lives = Math.max(0, h.lives - 1);
      if (h.lives > 0) {
        this.revive();
        return true;
      }
      h.hp = 0;
      h.dead = true;
      h.swing = -1;
      this.phase = 'over';
      this.events.emit('gameOver', { time: this.time });
    }
    return true;
  }

  /** Апотекарий поднимает павшего героя: полздоровья, отброс врагов, пара секунд неуязвимости. */
  private revive(): void {
    const h = this.hero;
    h.hp = h.maxHp * 0.6;
    h.invulnUntil = this.time + 2.5;
    h.kx = h.ky = 0;
    h.swing = -1;
    for (const e of this.enemiesIn(h.x, h.y, 420)) {
      this.push(e, h.x, h.y, 520);
      this.stun(e, 1.2);
    }
    for (const t of this.teles) t.cancelled = true;
    for (const s of this.shots) s.dead = true;
    this.fx({ kind: 'revive', x: h.x, y: h.y, r: 420 });
    this.events.emit('revive', { lives: h.lives });
  }

  /** Кто ударил героя: ближайший враг к точке удара. */
  attackerAt(x: number, y: number): Enemy | null {
    return this.nearestEnemy(x, y, 90) ?? this.nearestEnemy(this.hero.x, this.hero.y, 220);
  }

  private dropOrb(x: number, y: number, xp: number): void {
    if (this.orbs.length > 260) {
      // Слишком много сфер: сливаем опыт в случайную, чтобы ничего не потерять.
      const o = this.rng.pick(this.orbs);
      if (o.heal > 0) this.gainXp(xp);
      else o.xp += xp;
      return;
    }
    this.orbs.push({
      id: this.nextId++,
      x: x + this.rng.range(-10, 10),
      y: y + this.rng.range(-10, 10),
      xp,
      heal: 0,
      pull: 0,
      dead: false,
    });
  }

  private gainXp(xp: number, exact = false): void {
    const h = this.hero;
    if (h.level >= MAX_LEVEL) return;
    h.xp += exact ? xp : xp * (1 + this.meta.xp);
    while (h.level < MAX_LEVEL && h.xp >= h.xpNext) {
      h.xp -= h.xpNext;
      h.level++;
      h.points++;
      h.xpNext = xpForLevel(h.level);
      h.baseHp += h.def.hpPerLevel;
      h.baseDamage += h.def.damagePerLevel;
      h.baseArmor += h.def.armorPerLevel;
      this.recalc();
      this.events.emit('levelUp', { level: h.level });
      const tier = h.def.talents.find((t) => t.level === h.level);
      if (tier) {
        this.pendingTalent = tier.options;
        this.events.emit('talent', { options: tier.options });
      }
    }
  }

  // ───────────────────────── эффекты на врагах ─────────────────────────

  enemiesIn(x: number, y: number, radius: number): Enemy[] {
    const out: Enemy[] = [];
    for (const e of this.enemies) {
      if (e.dead) continue;
      const reach = radius + e.r;
      if (dist2(e.x, e.y, x, y) <= reach * reach) out.push(e);
    }
    return out;
  }

  slow(e: Enemy, amount: number, time: number): void {
    const real = e.def.boss ? amount * 0.5 : amount;
    if (this.time >= e.slowUntil || real >= e.slowAmt) {
      e.slowAmt = real;
      e.slowUntil = Math.max(e.slowUntil, this.time + time);
    }
  }

  /** Сбивает замах и текущую атаку врага. */
  private interrupt(e: Enemy): void {
    e.state = 'move';
    e.cd = Math.max(e.cd, 0.6);
    for (const t of this.teles) if (t.owner === e) t.cancelled = true;
  }

  fear(e: Enemy, time: number): boolean {
    if (e.def.boss) return false;
    e.fearUntil = Math.max(e.fearUntil, this.time + time);
    this.interrupt(e);
    return true;
  }

  stun(e: Enemy, time: number): void {
    if (e.def.boss) time *= 0.4;
    e.stunUntil = Math.max(e.stunUntil, this.time + time);
    this.interrupt(e);
  }

  /** Толчок от точки. Тяжёлые летят хуже, капитаны не летят совсем. */
  push(e: Enemy, fromX: number, fromY: number, force: number): void {
    if (e.def.boss) return;
    const dx = e.x - fromX;
    const dy = e.y - fromY;
    const d = Math.hypot(dx, dy) || 1;
    const k = force * (20 / Math.max(14, e.r));
    e.kx += (dx / d) * k;
    e.ky += (dy / d) * k;
  }

  burn(e: Enemy, dps: number, time: number): void {
    if (e.dead) return;
    e.burnDps = Math.max(this.time < e.burnUntil ? e.burnDps : 0, dps);
    e.burnUntil = Math.max(e.burnUntil, this.time + time);
  }

  bleed(e: Enemy, total: number, time: number): void {
    if (e.dead) return;
    e.bleedDps = Math.max(this.time < e.bleedUntil ? e.bleedDps : 0, total / time);
    e.bleedUntil = this.time + time;
  }

  addZone(kind: ZoneKind, x: number, y: number, r: number, time: number, dps: number, slow: number): Zone {
    const z: Zone = { id: this.nextId++, kind, x, y, r, until: this.time + time, tick: 0, dps, slow };
    this.zones.push(z);
    return z;
  }

  addAlly(kind: AllyKind, x: number, y: number, time: number, scale: number): Ally {
    const base = {
      ghost: { r: 22, type: 'phys' as DamageType, range: 70, interval: 0.9, speed: 340, shotSpeed: 0 },
      wolf: { r: 18, type: 'phys' as DamageType, range: 60, interval: 0.8, speed: 380, shotSpeed: 0 },
      rubric: { r: 22, type: 'warp' as DamageType, range: 420, interval: 1.2, speed: 170, shotSpeed: 760 },
      turret: { r: 20, type: 'phys' as DamageType, range: 440, interval: 0.55, speed: 0, shotSpeed: 900 },
      tarantul: { r: 22, type: 'phys' as DamageType, range: 480, interval: 0.5, speed: 0, shotSpeed: 950 },
      justaerin: { r: 26, type: 'phys' as DamageType, range: 80, interval: 1.1, speed: 250, shotSpeed: 0 },
      castellax: { r: 34, type: 'phys' as DamageType, range: 95, interval: 1.3, speed: 270, shotSpeed: 0 },
    }[kind];
    const p = this.clampToArena(x, y, base.r);
    const ally: Ally = {
      id: this.nextId++, kind, x: p.x, y: p.y, facing: this.hero.facing, until: this.time + time, scale,
      cd: 0.3, attackAt: -9, bornAt: this.time, dead: false, ...base,
    };
    this.allies.push(ally);
    this.events.emit('ally', { ally });
    return ally;
  }

  alliesOf(kind: AllyKind): number {
    let n = 0;
    for (const a of this.allies) if (!a.dead && a.kind === kind) n++;
    return n;
  }

  fireShot(x: number, y: number, angle: number, speed: number, dmg: number, type: DamageType, src: DamageSrc, crit = false, strike = 1, pierce = 0): void {
    const shot: HeroShot = {
      id: this.nextId++, x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      dmg, type, src, crit, strike, pierce, hit: [], life: 0.9, dead: false,
    };
    this.heroShots.push(shot);
    this.events.emit('heroShot', { shot });
  }

  // ───────────────────────── способности ─────────────────────────

  abilityReady(slot: AbilitySlot): boolean {
    const h = this.hero;
    const a = h.abilities[slot];
    if (h.dead || a.level <= 0 || a.cd > 0 || h.leap || this.on('lockUntil')) return false;
    if (this.phase === 'setup' || this.phase === 'camp') return false;
    return this.kit.canCast?.(this, slot) ?? true;
  }

  /** Куда целиться: по жесту игрока, иначе в ближайшего врага, иначе куда смотрит герой. */
  aimDir(aim: Aim | undefined, reach: number): { dx: number; dy: number; d: number } {
    const h = this.hero;
    if (aim) return { dx: aim.dx, dy: aim.dy, d: reach * clamp(aim.power, 0.25, 1) };
    const target = this.nearestEnemy(h.x, h.y, reach + 140);
    if (target) {
      const dx = target.x - h.x;
      const dy = target.y - h.y;
      const d = Math.hypot(dx, dy) || 1;
      return { dx: dx / d, dy: dy / d, d: Math.min(d, reach) };
    }
    return { dx: Math.cos(h.facing), dy: Math.sin(h.facing), d: reach * 0.8 };
  }

  /** Отправляет героя в прыжок или рывок. */
  launch(kind: Leap['kind'], slot: AbilitySlot, tx: number, ty: number, dur: number, level: number, power: number): void {
    const h = this.hero;
    const p = this.clampToArena(tx, ty, h.r);
    h.leap = { kind, slot, t: 0, dur, sx: h.x, sy: h.y, tx: p.x, ty: p.y, level, power, hit: new Set() };
    h.swing = -1;
    h.kx = h.ky = 0;
    if (p.x !== h.x || p.y !== h.y) h.facing = Math.atan2(p.y - h.y, p.x - h.x);
  }

  cast(slot: AbilitySlot, aim?: Aim): boolean {
    if (!this.abilityReady(slot)) return false;
    const h = this.hero;
    const a = h.abilities[slot];
    const lvl = a.level;
    a.cdMax = cooldownAt(h.def.abilities[slot], lvl) * h.cdr;
    if (slot === 'q' && (h.talents.has('loken_dash') || h.talents.has('abaddon_fist'))) a.cdMax -= 3;
    a.cd = a.cdMax;
    if (this.passive('bloodletting')) h.hp = Math.max(1, h.hp - h.maxHp * 0.05);
    if (this.has('vox')) h.v.voxUntil = this.time + 2;

    this.events.emit('cast', { slot, x: h.x, y: h.y });
    this.runAbility(slot, lvl, aim, 1);
    if (this.has('bloodstone')) {
      const healed = this.healHero(h.maxHp * 0.04);
      if (healed > 8) this.events.emit('heal', { amount: healed });
    }
    if (slot === 'r' && this.has('tesseract')) {
      for (const s2 of ['q', 'w', 'e'] as const) h.abilities[s2].cd = 0;
      this.fx({ kind: 'refresh', x: h.x, y: h.y, r: 120 });
    }
    if (this.passive('rift')) {
      const at = this.densest(h.x, h.y, 520, 140);
      if (at) {
        this.addZone('rift', at.x, at.y, 120, 4, this.pv('rift'), 0);
        this.fx({ kind: 'rift', x: at.x, y: at.y, r: 120 });
      }
    }
    if (this.passive('builder')) {
      const a2 = this.rng.range(0, TAU);
      this.addAlly('turret', h.x + Math.cos(a2) * 60, h.y + Math.sin(a2) * 60, this.pv('builder'), 0.4);
    }
    if (this.passive('echo')) {
      this.queued.push({ at: this.time + 1.5, slot, lvl, aim, power: this.pv('echo') / 100 });
    }
    this.kit.afterCast?.(this, slot, lvl, aim);
    return true;
  }

  /** Повтор способности без перезарядки: эхо, заряды Аримана. */
  queueCast(delay: number, slot: AbilitySlot, lvl: number, aim: Aim | undefined, power: number): void {
    this.queued.push({ at: this.time + delay, slot, lvl, aim, power });
  }

  private runAbility(slot: AbilitySlot, lvl: number, aim: Aim | undefined, power: number): void {
    this.kit.cast(this, slot, lvl, aim, power);
    if (this.passive('chain')) this.chainLightning(power);
  }

  private chainLightning(power: number): void {
    const h = this.hero;
    this.chain(h.x, h.y, 5, (this.pv('chain') + 10 * h.level) * power, 'warp', 'ability');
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

  /** Несколько ближайших врагов, от ближнего к дальнему. */
  nearestEnemies(x: number, y: number, maxDist: number, count: number): Enemy[] {
    const found: { e: Enemy; d: number }[] = [];
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = dist2(e.x, e.y, x, y) - e.r * e.r;
      if (d < maxDist * maxDist) found.push({ e, d });
    }
    found.sort((a, b) => a.d - b.d);
    return found.slice(0, count).map((f) => f.e);
  }

  // ───────────────────────── шаг симуляции ─────────────────────────

  step(dt: number, input: MoveInput): void {
    if (this.phase === 'over' || this.phase === 'setup' || this.phase === 'camp' || this.pendingTalent) return;
    this.time += dt;
    this.recalc();
    this.stepHero(dt, input);
    this.stepGear(dt);
    this.stepRound(dt);
    this.stepEnemies(dt);
    this.stepAllies(dt);
    this.stepTelegraphs(dt);
    this.stepShots(dt);
    this.stepHeroShots(dt);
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
    if (h.hp < h.maxHp) this.healHero(h.regen * dt);
    if (this.passive('blood_feast') && this.phase === 'fight') h.hp = Math.max(1, h.hp - h.maxHp * 0.01 * dt);

    for (let i = this.queued.length - 1; i >= 0; i--) {
      const q = this.queued[i];
      if (this.time < q.at) continue;
      this.queued.splice(i, 1);
      if (!h.leap) this.runAbility(q.slot, q.lvl, q.aim, q.power);
    }
    this.kit.step?.(this, dt);

    if (h.leap) {
      const leap = h.leap;
      leap.t += dt;
      const k = clamp(leap.t / leap.dur, 0, 1);
      h.x = leap.sx + (leap.tx - leap.sx) * k;
      h.y = leap.sy + (leap.ty - leap.sy) * k;
      h.moving = true;
      if (leap.kind === 'dash') {
        for (const e of this.enemiesIn(h.x, h.y, h.r + 34)) {
          if (leap.hit.has(e.id)) continue;
          leap.hit.add(e.id);
          this.kit.leapHit?.(this, e, leap);
        }
      }
      if (k >= 1) {
        h.leap = null;
        h.atkCd = Math.min(h.atkCd, 0.1);
        if (leap.kind === 'jump') this.jumpLand();
        else this.kit.leapEnd?.(this, leap);
      }
      return;
    }
    if (this.on('lockUntil')) return;

    let mx = input.mx;
    let my = input.my;
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    h.moving = len > 0.18;
    if (h.moving) {
      h.x += mx * h.speed * dt;
      h.y += my * h.speed * dt;
      h.facing = Math.atan2(my, mx);
      h.stillT = 0;
      h.runT += dt;
      if (this.has('servos') && h.runT >= 2) h.v.servoReady = 1;
      if (this.passive('momentum') && h.runT >= 1) h.v.momReady = 1;
      if (this.passive('fire_trail')) {
        h.v.trailT = (h.v.trailT ?? 0) - dt;
        if (h.v.trailT <= 0) {
          h.v.trailT = 0.11;
          this.addZone('fire', h.x, h.y, 36, 2.2, (h.speed * this.pv('fire_trail')) / 100, 0);
        }
      }
    } else {
      h.stillT += dt;
      h.runT = 0;
    }
    if (this.on('haloUntil')) h.kx = h.ky = 0;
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

    // Атака: клинок бьёт и на ходу, стрелок — только стоя. С «Огнём с хода» — только на бегу.
    const runGun = this.passive('run_gun') > 0;
    const melee = !h.def.shotSpeed;
    const canAttack = runGun ? h.moving : melee || !h.moving;
    if (h.swing >= 0) {
      if (!runGun && !melee && h.moving) {
        h.swing = -1;
        h.atkCd = 0.05;
      } else {
        h.swing -= dt;
        if (h.swing <= 0) {
          h.swing = -1;
          // На бегу цель успевает сместиться — бьём туда, где она сейчас.
          if (melee && h.moving) {
            const t = this.nearestEnemy(h.x, h.y, h.range + 30);
            if (t) h.swingAngle = Math.atan2(t.y - h.y, t.x - h.x);
          }
          this.resolveAttack();
        }
      }
    } else {
      h.atkCd -= dt;
      if (canAttack && h.atkCd <= 0) {
        const target = this.nearestEnemy(h.x, h.y, h.range);
        if (target) {
          const interval = this.attackInterval();
          h.swingDur = Math.min(0.2, interval * 0.24);
          h.swing = h.swingDur;
          h.atkCd = interval - h.swingDur;
          h.swingAngle = Math.atan2(target.y - h.y, target.x - h.x);
          if (!h.moving) h.facing = h.swingAngle;
          this.events.emit('swingStart', { angle: h.swingAngle, dur: h.swingDur });
        }
      }
    }
  }

  private resolveAttack(): void {
    const h = this.hero;
    const range = h.range;
    let crit = this.rng.chance(h.critChance);
    if (h.v.nextCrit) {
      crit = true;
      h.v.nextCrit = 0;
    }
    let strike = h.strike;
    if (h.v.servoReady) {
      strike *= 1.5;
      h.v.servoReady = 0;
      h.runT = 0;
    }
    if (h.v.execReady) {
      strike *= 2;
      h.v.execReady = 0;
    }
    if (this.passive('momentum') && h.v.momReady) {
      h.v.momReady = 0;
      strike *= this.pv('momentum') / 100;
      h.v.momHit = 1;
    }
    if (h.def.shotSpeed) {
      this.volley(1, crit, strike);
      const n = (h.v.volleys = (h.v.volleys ?? 0) + 1);
      const stasis = this.has('stasis_arc');
      if (this.has('arc_rifle') && n % (stasis ? 3 : 4) === 0) this.chain(h.x, h.y, 4, 70 + 6 * h.level, 'phys', 'item', stasis ? 0.5 : 0);
      if (this.passive('barrage') && n % 3 === 0) h.v.barrageAt = this.time + 0.16;
      this.sideFire(strike);
      this.events.emit('heroAttack', { angle: h.swingAngle, crit, hits: 0, ranged: true });
      return;
    }
    const hit: Enemy[] = [];
    for (const e of this.enemies) {
      if (e.dead) continue;
      const dx = e.x - h.x;
      const dy = e.y - h.y;
      const reach = range + e.r;
      const d2 = dx * dx + dy * dy;
      if (d2 > reach * reach) continue;
      const close = d2 < (h.r + e.r + 6) ** 2;
      if (!close && Math.abs(angleDiff(Math.atan2(dy, dx), h.swingAngle)) > h.def.attackArc) continue;
      hit.push(e);
    }
    // Парные клинки: раз в 3 с удар проходит дважды и замедляет.
    const twin = this.has('twin_blades') && !this.on('twinAt') && hit.length > 0;
    if (twin) h.v.twinAt = this.time + 3;
    const shove = h.v.momHit ? 260 : crit ? 150 : 90;
    h.v.momHit = 0;
    for (const e of hit) {
      this.damageEnemy(e, h.damage * strike, h.def.attackType, 'attack', crit);
      if (twin) {
        this.damageEnemy(e, h.damage * strike, h.def.attackType, 'attack', false);
        this.slow(e, 0.4, 1.5);
      }
      this.push(e, h.x, h.y, shove);
    }
    if (twin) this.fx({ kind: 'twin', x: h.x, y: h.y, angle: h.swingAngle, r: range });
    // Эвисцератор: рассечение по всем вокруг, кроме уже задетых.
    if (this.has('eviscerator')) {
      const struck = new Set(hit.map((e) => e.id));
      let any = false;
      for (const e of this.enemiesIn(h.x, h.y, range + 30)) {
        if (struck.has(e.id)) continue;
        any = true;
        this.damageEnemy(e, h.damage * strike * 0.4, h.def.attackType, 'item', crit);
      }
      if (any || hit.length > 0) this.fx({ kind: 'cleave', x: h.x, y: h.y, r: range + 30 });
    }
    // Вихрь резни: каждая 3-я атака — круговой удар.
    if (this.passive('whirl')) {
      const n = (h.v.whirlN = (h.v.whirlN ?? 0) + 1);
      if (n % 3 === 0) {
        for (const e of this.enemiesIn(h.x, h.y, 200)) {
          this.damageEnemy(e, (h.damage * strike * this.pv('whirl')) / 100, h.def.attackType, 'item', crit);
          this.push(e, h.x, h.y, 120);
        }
        this.fx({ kind: 'whirl', x: h.x, y: h.y, r: 200 });
      }
    }
    this.afterAttack(hit, strike, crit);
    this.sideFire(strike);
    this.events.emit('heroAttack', { angle: h.swingAngle, crit, hits: hit.length, ranged: false });
  }

  /**
   * Залп стрелка: по снаряду в каждого из ближайших врагов. Первый бьёт в полную силу, остальные на 70%.
   * mult < 1 — повтор залпа («Шквал»).
   */
  private volley(mult: number, crit: boolean, strike: number): void {
    const h = this.hero;
    const speed = h.def.shotSpeed ?? 900;
    const count = (h.def.shotCount ?? 1) + (h.def.shotCount ? Math.floor(h.level / 7) : 0) + (this.has('autoloader') ? 1 : 0);
    const targets = this.nearestEnemies(h.x, h.y, h.range + 60, count);
    if (targets.length > 0) h.swingAngle = Math.atan2(targets[0].y - h.y, targets[0].x - h.x);
    const pierce = (h.def.shotPierce ?? 0) + (this.has('kraken') ? 2 : 0);
    for (let i = 0; i < Math.max(1, targets.length); i++) {
      const t = targets[i];
      const ang = t ? Math.atan2(t.y - h.y, t.x - h.x) : h.swingAngle;
      this.fireShot(h.x + Math.cos(ang) * 30, h.y + Math.sin(ang) * 30, ang, speed, h.damage * mult * (i === 0 ? 1 : 0.7), h.def.attackType, 'attack', crit, strike, pierce);
    }
  }

  /** Молния по цепочке врагов от точки. */
  chain(x: number, y: number, count: number, dmg: number, type: DamageType, src: DamageSrc, stun = 0): void {
    const used = new Set<number>();
    for (let i = 0; i < count; i++) {
      let best: Enemy | null = null;
      let bestD = (i === 0 ? 560 : 300) ** 2;
      for (const e of this.enemies) {
        if (e.dead || used.has(e.id)) continue;
        const d = dist2(e.x, e.y, x, y);
        if (d < bestD) {
          bestD = d;
          best = e;
        }
      }
      if (!best) break;
      used.add(best.id);
      this.fx({ kind: 'bolt', x, y, x2: best.x, y2: best.y });
      x = best.x;
      y = best.y;
      this.damageEnemy(best, dmg, type, src);
      if (stun > 0 && !best.dead) this.stun(best, stun);
    }
  }

  /** Точка, где рядом больше всего врагов (центр толпы). */
  densest(x: number, y: number, maxDist: number, radius: number): { x: number; y: number } | null {
    let best: Enemy | null = null;
    let bestN = 0;
    for (const e of this.enemies) {
      if (e.dead || dist2(e.x, e.y, x, y) > maxDist * maxDist) continue;
      const n = this.enemiesIn(e.x, e.y, radius).length;
      if (n > bestN) {
        bestN = n;
        best = e;
      }
    }
    return best ? { x: best.x, y: best.y } : null;
  }

  /** Где сейчас пси-сферы «Кольца Тзинча». */
  orbPositions(): { x: number; y: number }[] {
    const h = this.hero;
    if (!this.passive('orbs')) return [];
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < 3; i++) {
      const a = this.time * 2.6 + (i * TAU) / 3;
      out.push({ x: h.x + Math.cos(a) * 120, y: h.y + Math.sin(a) * 120 });
    }
    return out;
  }

  /** Приземление «Прыжкового ранца». */
  private jumpLand(): void {
    const h = this.hero;
    const thunder = this.has('thunder_pack');
    for (const e of this.enemiesIn(h.x, h.y, 150)) {
      this.damageEnemy(e, h.damage, 'phys', 'item');
      this.slow(e, 0.4, 1.5);
      if (thunder) this.stun(e, 1);
      this.push(e, h.x, h.y, 140);
    }
    this.fx({ kind: 'jump', x: h.x, y: h.y, r: 150 });
    if (thunder) this.fx({ kind: 'bash', x: h.x, y: h.y });
  }

  /** «Огонь с хода»: каждая атака — ещё и очередь из болт-пистолета по трём ближайшим врагам. */
  private sideFire(strike: number): void {
    if (!this.passive('run_gun')) return;
    const h = this.hero;
    const dmg = (h.damage * strike * this.pv('run_gun', 'b')) / 100;
    for (const t of this.nearestEnemies(h.x, h.y, 460, 3)) {
      const ang = Math.atan2(t.y - h.y, t.x - h.x);
      this.fireShot(h.x + Math.cos(ang) * 26, h.y + Math.sin(ang) * 26, ang, 1000, dmg, 'phys', 'item', false, 1, 0);
    }
  }

  /** Всё, что предметы и пассивки добавляют к обычной атаке. */
  private afterAttack(hit: Enemy[], strike: number, crit: boolean): void {
    const h = this.hero;
    this.kit.attackDone?.(this, hit.length);
    if (hit.length === 0) return;
    const first = hit[0];
    const n = (h.v.attacks = (h.v.attacks ?? 0) + 1);
    if (this.has('chainblade') && n % 4 === 0) for (const e of hit) this.bleed(e, 60, 3);
    if (this.has('promethium') && n % 5 === 0) for (const e of hit) this.burn(e, 22, 3);
    if (this.has('bolts')) {
      const hell = this.has('hellfire');
      this.delayed.push({ at: this.time + 0.5, x: first.x, y: first.y, r: hell ? 110 : 75, dmg: h.damage * strike * (hell ? 0.8 : 0.4) });
    }
    if (this.has('scope') && crit) for (const e of hit) e.markUntil = this.time + 3;
    if (this.passive('executioner')) for (const e of hit) this.stun(e, 0.4);
    if (this.has('thunder_hammer') && this.rng.chance(0.2)) {
      this.fx({ kind: 'bash', x: first.x, y: first.y, r: 60 });
      this.damageEnemy(first, 90, 'phys', 'item');
      this.stun(first, 0.8);
    }
    if (this.passive('ricochet')) {
      const dmg = (h.damage * strike * this.pv('ricochet')) / 100;
      const used = new Set(hit.map((e) => e.id));
      let x = first.x;
      let y = first.y;
      for (let i = 0; i < 4; i++) {
        let best: Enemy | null = null;
        let bestD = 300 * 300;
        for (const e of this.enemies) {
          if (e.dead || used.has(e.id)) continue;
          const d = dist2(e.x, e.y, x, y);
          if (d < bestD) {
            bestD = d;
            best = e;
          }
        }
        if (!best) break;
        used.add(best.id);
        this.fx({ kind: 'bolt', x, y, x2: best.x, y2: best.y });
        x = best.x;
        y = best.y;
        this.damageEnemy(best, dmg, h.def.attackType, 'attack', crit);
      }
    }
  }

  /** Предметы и пассивки, которые работают сами по себе. */
  private stepGear(dt: number): void {
    const h = this.hero;
    const v = h.v;
    if (h.dead) return;
    if (this.has('heart') && h.hp < h.maxHp * 0.3 && !this.on('heartAt')) {
      v.heartAt = this.time + 30;
      v.heartUntil = this.time + 5;
    }
    for (let i = this.delayed.length - 1; i >= 0; i--) {
      const d = this.delayed[i];
      if (this.time < d.at) continue;
      this.delayed.splice(i, 1);
      this.fx({ kind: 'nova', x: d.x, y: d.y, r: d.r });
      for (const e of this.enemiesIn(d.x, d.y, d.r)) this.damageEnemy(e, d.dmg, 'phys', 'item');
    }
    if (this.phase !== 'fight') return;
    if (this.has('frag')) {
      v.fragT = (v.fragT ?? 6) - dt;
      if (v.fragT <= 0 && this.enemies.length > 0) {
        v.fragT = 10;
        let best: Enemy | null = null;
        let bestN = -1;
        for (let i = 0; i < 10; i++) {
          const e = this.rng.pick(this.enemies);
          if (e.dead || dist2(e.x, e.y, h.x, h.y) > 620 * 620) continue;
          const n = this.enemiesIn(e.x, e.y, 120).length;
          if (n > bestN) {
            bestN = n;
            best = e;
          }
        }
        if (best) {
          this.fx({ kind: 'grenade', x: best.x, y: best.y, r: 125, x2: h.x, y2: h.y });
          for (const e of this.enemiesIn(best.x, best.y, 125)) this.damageEnemy(e, 80, 'phys', 'item');
          if (this.has('inferno')) {
            v.fragT = 6;
            this.addZone('fire', best.x, best.y, 110, 3, 30, 0);
          }
        } else {
          v.fragT = 1;
        }
      }
    }
    if (this.has('skull')) {
      v.skullT = (v.skullT ?? 0) - dt;
      if (v.skullT <= 0) {
        v.skullT = 0.5;
        const e = this.nearestEnemy(h.x, h.y, 380);
        if (e) {
          this.fx({ kind: 'laser', x: h.x - 38, y: h.y - 30, x2: e.x, y2: e.y });
          this.damageEnemy(e, 7.5, 'phys', 'item');
        }
      }
    }
    if (this.has('crucible')) {
      v.crucT = (v.crucT ?? 0) - dt;
      if (v.crucT <= 0) {
        v.crucT = 0.5;
        for (const e of this.enemiesIn(h.x, h.y, 240)) this.damageEnemy(e, 12, 'phys', 'fire');
      }
    }
    if (this.has('spear')) {
      v.spearT = (v.spearT ?? 4) - dt;
      if (v.spearT <= 0) {
        const eye = this.has('eye_tzeentch');
        const pool = this.enemiesIn(h.x, h.y, 650).sort((a, b) => b.hp - a.hp).slice(0, eye ? 3 : 1);
        if (pool.length > 0) {
          v.spearT = eye ? 4 : 7;
          for (const best of pool) {
            this.fx({ kind: 'spear', x: h.x, y: h.y, x2: best.x, y2: best.y });
            this.damageEnemy(best, 220 + 10 * h.level, 'warp', 'item');
            if (eye && !best.dead) {
              best.vulnAmt = this.time < best.vulnUntil ? Math.max(best.vulnAmt, 0.15) : 0.15;
              best.vulnUntil = Math.max(best.vulnUntil, this.time + 4);
            }
          }
        } else v.spearT = 0.5;
      }
    }
    if (this.has('jump_pack') && !h.leap && !this.on('lockUntil')) {
      v.jumpT = (v.jumpT ?? 3) - dt;
      if (v.jumpT <= 0) {
        const e = this.nearestEnemy(h.x, h.y, 560);
        if (e && dist2(e.x, e.y, h.x, h.y) > 220 * 220) {
          v.jumpT = this.has('thunder_pack') ? 4 : 7;
          const d = Math.hypot(e.x - h.x, e.y - h.y) || 1;
          const stop = Math.max(0, d - e.r - h.r - 10);
          this.launch('jump', 'q', h.x + ((e.x - h.x) / d) * stop, h.y + ((e.y - h.y) / d) * stop, 0.38, 1, 1);
        } else v.jumpT = 0.4;
      }
    }
    if ((v.barrageAt ?? -1) > 0 && this.time >= v.barrageAt) {
      v.barrageAt = -1;
      this.volley(this.pv('barrage') / 100, false, h.strike);
      this.events.emit('heroAttack', { angle: h.swingAngle, crit: false, hits: 0, ranged: true });
    }
    for (const o of this.orbPositions()) {
      for (const e of this.enemiesIn(o.x, o.y, 24)) {
        if (this.time - (e.orbAt ?? -9) < 0.6) continue;
        e.orbAt = this.time;
        this.damageEnemy(e, this.pv('orbs') + 3 * h.level, 'warp', 'item');
      }
    }
    if (this.passive('wolves') && this.alliesOf('wolf') < 2) {
      this.addAlly('wolf', h.x + this.rng.range(-70, 70), h.y + this.rng.range(-70, 70), 1e9, this.pv('wolves') / 100);
    }
  }

  private stepAllies(dt: number): void {
    const h = this.hero;
    for (const a of this.allies) {
      if (a.dead) continue;
      if (this.time >= a.until) {
        a.dead = true;
        this.events.emit('allyGone', { ally: a });
        continue;
      }
      if (a.kind === 'wolf') a.scale = this.pv('wolves') / 100;
      const target = this.nearestEnemy(a.x, a.y, a.speed > 0 ? 560 : a.range);
      a.cd -= dt * (this.kit.allyHaste?.(this, a) ?? 1);
      if (target) {
        const dx = target.x - a.x;
        const dy = target.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        a.facing = Math.atan2(dy, dx);
        const reach = a.range + target.r;
        if (d > reach * 0.92 && a.speed > 0) {
          a.x += (dx / d) * a.speed * dt;
          a.y += (dy / d) * a.speed * dt;
        }
        if (d <= reach && a.cd <= 0) {
          a.cd = a.interval;
          a.attackAt = this.time;
          const dmg = h.damage * a.scale * (this.has('standard') ? 1.5 : 1);
          if (a.shotSpeed > 0) this.fireShot(a.x + (dx / d) * 28, a.y + (dy / d) * 28, a.facing, a.shotSpeed, dmg, a.type, 'ally');
          else if (a.kind === 'castellax') {
            // Кастелакс бьёт кулаком по области и поджигает.
            this.fx({ kind: 'boom', x: target.x, y: target.y, r: 120 });
            for (const o of this.enemiesIn(target.x, target.y, 120)) {
              this.damageEnemy(o, dmg, a.type, 'ally');
              this.burn(o, dmg * 0.15, 3);
            }
          } else this.damageEnemy(target, dmg, a.type, 'ally');
        }
      } else if (a.speed > 0) {
        // Нет целей — держимся рядом с героем.
        const dx = h.x - a.x;
        const dy = h.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d > 130) {
          a.x += (dx / d) * a.speed * dt;
          a.y += (dy / d) * a.speed * dt;
          a.facing = Math.atan2(dy, dx);
        }
      }
      if (a.speed > 0) {
        const p = this.clampToArena(a.x, a.y, a.r);
        a.x = p.x;
        a.y = p.y;
      }
    }
  }

  private stepHeroShots(dt: number): void {
    for (const s of this.heroShots) {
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
      for (const e of this.enemies) {
        if (e.dead) continue;
        const reach = e.r + 9;
        if (dist2(e.x, e.y, s.x, s.y) > reach * reach || s.hit.includes(e.id)) continue;
        const first = s.hit.length === 0;
        s.hit.push(e.id);
        this.damageEnemy(e, s.dmg * s.strike, s.type, s.src, s.crit);
        if (s.src === 'attack' && first) this.afterAttack([e], s.strike, s.crit);
        if (s.src === 'attack' && this.passive('explosive')) {
          const boom = (s.dmg * s.strike * this.pv('explosive')) / 100;
          this.fx({ kind: 'burst', x: s.x, y: s.y, r: 90 });
          for (const o of this.enemiesIn(s.x, s.y, 90)) if (o !== e) this.damageEnemy(o, boom, s.type, 'item');
        }
        if (s.pierce-- <= 0) {
          s.dead = true;
          break;
        }
      }
    }
  }

  // ───────────────────────── лагерь и лавки ─────────────────────────

  private openCamp(reward: number): void {
    const arsenal = this.rollArsenal();
    // После капитана Лавка улучшений есть всегда; в остальных лагерях — одна случайная из двух.
    const afterBoss = !!this.currentRound?.captain;
    const upgradeShop = afterBoss || this.rng.chance(0.5);
    const rewards: RewardOffer[] = [];
    if (afterBoss) rewards.push(this.trophyOffer());
    for (let i = 0; i < this.rescued; i++) rewards.push(this.rescueOffer());
    this.rescued = 0;
    // Вольный торговец заходит после каждого капитана и примерно в каждый второй лагерь.
    const traderHere = afterBoss || (this.roundIndex >= 1 && this.rng.chance(0.55));
    const offers = traderHere ? this.rollPacts() : [];
    this.camp = {
      arsenal,
      rewards,
      trader: offers.length > 0 ? { offers, taken: false } : null,
      rerollPrice: this.meta.freeReroll ? 0 : REROLL_PRICE,
      apothecary: afterBoss || !upgradeShop ? { healed: false, stim: '' } : null,
      upgrades: upgradeShop ? this.rollPassives(3, true).map((id) => ({ id, taken: false })) : null,
      reward,
      next: roundDef(this.roundIndex + 1),
    };
    this.phase = 'camp';
    this.events.emit('camp', { camp: this.camp });
  }

  buyItem(index: number): boolean {
    const camp = this.camp;
    const h = this.hero;
    const id = camp?.arsenal[index];
    if (!camp || !id || h.items.length >= ITEM_SLOTS || h.gold < this.itemPrice(id)) return false;
    h.gold -= this.itemPrice(id);
    h.items.push(id);
    camp.arsenal[index] = null;
    this.recalc();
    return true;
  }

  /** Продажа возвращает половину цены. */
  sellItem(slot: number): boolean {
    const h = this.hero;
    const id = h.items[slot];
    if (!this.camp || !id) return false;
    h.items.splice(slot, 1);
    h.gold += this.sellValue(id);
    this.recalc();
    return true;
  }

  rerollArsenal(): boolean {
    const camp = this.camp;
    const h = this.hero;
    if (!camp || h.gold < camp.rerollPrice) return false;
    h.gold -= camp.rerollPrice;
    camp.rerollPrice = camp.rerollPrice === 0 ? REROLL_PRICE : camp.rerollPrice + REROLL_PRICE;
    camp.arsenal = this.rollArsenal();
    return true;
  }

  /**
   * Пять товаров Арсенала: только вещи под класс героя.
   * Хотя бы две — именно для его класса, а не общие: так видно, во что собирать героя.
   */
  private rollArsenal(): ItemId[] {
    const fit = SHOP_IDS.filter((id) => !this.has(id) && itemFits(id, this.classes));
    const own = fit.filter((id) => ITEMS[id].for);
    const out: ItemId[] = [];
    // Чем дальше забег, тем чаще редкие вещи. Легендарные — только после первого капитана.
    const r = Math.max(0, this.roundIndex) + (this.meta.rareEarly ? 1 : 0);
    const weight: Record<number, number> = { 1: Math.max(8, 46 - r * 7), 2: 38, 3: r >= 1 ? 12 + r * 5 : 0, 4: r >= 3 ? 4 + r * 2 : 0 };
    const take = (list: ItemId[]): void => {
      const pick = list.filter((id) => !out.includes(id) && weight[itemTier(id)] > 0);
      let total = 0;
      for (const id of pick) total += weight[itemTier(id)];
      let roll = this.rng.next() * total;
      for (const id of pick) {
        roll -= weight[itemTier(id)];
        if (roll <= 0) {
          out.push(id);
          return;
        }
      }
    };
    take(own);
    take(own);
    let guard = 0;
    while (out.length < this.meta.shopSize && guard++ < 20) take(fit);
    return out;
  }

  /** Цена с учётом скидки Реликвария. */
  price(base: number): number {
    return Math.round(base * (1 - this.meta.discount));
  }

  itemPrice(id: ItemId): number {
    return this.price(ITEMS[id].price);
  }

  /** Продажа: половина всего, что за вещь отдано, со сборкой — вместе с частями. */
  sellValue(id: ItemId): number {
    const it = ITEMS[id];
    let total = it.price;
    if (it.recipe) for (const part of it.recipe) total += ITEMS[part].price;
    return Math.floor(total / 2);
  }

  /** Сборки, части которых уже лежат в сумке героя. */
  craftable(): ItemId[] {
    const h = this.hero;
    const out: ItemId[] = [];
    for (const id of h.items) {
      for (const r of SHOP_RECIPES) {
        const parts = ITEMS[r].recipe!;
        if (parts.includes(id) && parts.every((p) => h.items.includes(p)) && !out.includes(r)) out.push(r);
      }
    }
    return out;
  }

  craft(id: ItemId): boolean {
    const h = this.hero;
    const parts = ITEMS[id].recipe;
    const price = this.itemPrice(id);
    if (!this.camp || !parts || !parts.every((p) => h.items.includes(p)) || h.gold < price) return false;
    h.gold -= price;
    const at = h.items.indexOf(parts[0]);
    h.items.splice(at, 1, id);
    h.items.splice(h.items.indexOf(parts[1]), 1);
    this.recalc();
    this.fx({ kind: 'refresh', x: h.x, y: h.y, r: 120 });
    return true;
  }

  lifePrice(): number {
    return this.price(LIFE_PRICE + 100 * (this.hero.v.livesBought ?? 0));
  }

  buyLife(): boolean {
    const h = this.hero;
    const price = this.lifePrice();
    if (!this.camp?.apothecary || h.gold < price) return false;
    h.gold -= price;
    h.lives++;
    h.v.livesBought = (h.v.livesBought ?? 0) + 1;
    return true;
  }

  campHeal(): boolean {
    const ap = this.camp?.apothecary;
    if (!ap || ap.healed) return false;
    ap.healed = true;
    this.healHero(this.hero.maxHp * this.meta.healFrac);
    return true;
  }

  buyStim(kind: 'haste' | 'armor'): boolean {
    const ap = this.camp?.apothecary;
    const h = this.hero;
    if (!ap || ap.stim || h.gold < this.price(STIM_PRICE)) return false;
    h.gold -= this.price(STIM_PRICE);
    ap.stim = kind;
    h.v.stimRound = this.roundIndex + 1;
    h.v.stimKind = kind === 'haste' ? 1 : 2;
    return true;
  }

  passivePrice(id: PassiveId): number {
    return this.price(this.passive(id) > 0 ? PASSIVE_PRICE.upgrade : PASSIVE_PRICE.fresh);
  }

  buyPassive(index: number): boolean {
    const offer = this.camp?.upgrades?.[index];
    const h = this.hero;
    if (!offer || offer.taken) return false;
    const owned = this.passive(offer.id);
    if (owned >= 2 || (owned === 0 && h.passives.length >= PASSIVE_SLOTS)) return false;
    const price = this.passivePrice(offer.id);
    if (h.gold < price) return false;
    h.gold -= price;
    offer.taken = true;
    this.addPassive(offer.id);
    return true;
  }

  leaveCamp(): void {
    if (this.phase !== 'camp' || !this.camp) return;
    // Невыбранные награды забираем первым вариантом, чтобы не пропали.
    while (this.camp.rewards.length > 0) {
      const offer = this.camp.rewards[0];
      if (!offer.options.some((_, i) => this.claimReward(i))) this.camp.rewards.shift();
    }
    this.camp = null;
    this.phase = 'break';
    this.breakLeft = 1.6;
  }

  // ───────────────────────── Вольный торговец ─────────────────────────

  private rollPacts(): PactId[] {
    const h = this.hero;
    const pool = PACT_IDS.filter((id) => !h.pacts.includes(id) && (id !== 'blood' || h.lives > 1));
    const out: PactId[] = [];
    while (pool.length > 0 && out.length < 3) out.push(pool.splice(this.rng.int(0, pool.length - 1), 1)[0]);
    return out;
  }

  /** Заключить одну из сделок торговца. За лагерь — только одну. */
  takePact(index: number): boolean {
    const trader = this.camp?.trader;
    const h = this.hero;
    if (this.phase !== 'camp' || !trader || trader.taken) return false;
    const id = trader.offers[index];
    if (!id) return false;
    let won: boolean | undefined;
    if (id === 'blood') {
      if (h.lives <= 1) return false;
      h.lives--;
      h.gold += PACT_NUM.blood.gold;
    } else if (id === 'dice') {
      won = this.rng.chance(0.5);
      h.gold = won ? h.gold + PACT_NUM.dice.win : Math.max(0, h.gold - PACT_NUM.dice.lose);
    } else {
      h.pacts.push(id);
      if (id === 'writ') h.lives++;
    }
    trader.taken = true;
    this.recalc();
    this.events.emit('pact', { id, won });
    return true;
  }

  // ───────────────────────── награды ─────────────────────────

  /** Трофей капитана: реликвии своего героя на выбор, а когда кончатся — легендарные вещи. */
  private trophyOffer(): RewardOffer {
    const h = this.hero;
    const free = relicsOf(h.def.id).filter((id) => !this.relic(id));
    const options: RewardOption[] = [];
    while (free.length > 0 && options.length < this.meta.trophyChoice) {
      options.push({ kind: 'relic', id: free.splice(this.rng.int(0, free.length - 1), 1)[0] });
    }
    const rare = SHOP_IDS.filter((id) => itemTier(id) >= 3 && !this.has(id) && itemFits(id, this.classes));
    while (options.length < this.meta.trophyChoice - 1 && rare.length > 0) {
      options.push({ kind: 'item', id: rare.splice(this.rng.int(0, rare.length - 1), 1)[0] });
    }
    options.push({ kind: 'gold', amount: Math.round(250 * this.meta.rescueMult) });
    return { kind: 'trophy', options };
  }

  /** Спасённый пленник благодарит: реквизиции, вещь или опыт. */
  private rescueOffer(): RewardOffer {
    const r = Math.max(0, this.roundIndex);
    const pool = SHOP_IDS.filter((id) => itemTier(id) <= (r >= 3 ? 3 : 2) && !this.has(id) && itemFits(id, this.classes));
    const options: RewardOption[] = [{ kind: 'gold', amount: Math.round((90 + 25 * r) * this.meta.rescueMult) }];
    if (pool.length > 0) options.push({ kind: 'item', id: pool[this.rng.int(0, pool.length - 1)] });
    options.push({ kind: 'xp' });
    return { kind: 'rescue', options };
  }

  /** Взять вариант из первой награды в очереди. */
  claimReward(index: number): boolean {
    const camp = this.camp;
    const offer = camp?.rewards[0];
    const opt = offer?.options[index];
    const h = this.hero;
    if (!camp || !offer || !opt) return false;
    if (opt.kind === 'item') {
      if (h.items.length >= ITEM_SLOTS) return false;
      h.items.push(opt.id);
    } else if (opt.kind === 'relic') {
      if (this.relic(opt.id)) return false;
      h.relics.push(opt.id);
    } else if (opt.kind === 'gold') {
      h.gold += opt.amount;
    } else {
      this.gainXp(Math.max(0, h.xpNext - h.xp), true);
    }
    camp.rewards.shift();
    this.recalc();
    return true;
  }

  /** Сколько Печатей принёс забег: за раунды и за капитанов, с учётом сложности. */
  sealsEarned(): number {
    const cleared = Math.max(0, this.roundIndex + (this.phase === 'camp' || this.phase === 'break' ? 1 : 0));
    const base = cleared * 2 + this.stats.captains * 6 + this.stats.rescued;
    return Math.round(base * DIFFICULTIES[this.difficulty].seals);
  }

  // ───────────────────────── пленники ─────────────────────────

  /** Посреди раунда в стороне появляется пленник. Постой рядом 2,5 с — он свободен. */
  private stepPrisoner(dt: number, def: RoundDef): void {
    const h = this.hero;
    if (!this.prisoner && !this.prisonerDone && !def.captain && this.roundTime >= 16) {
      this.prisonerDone = true;
      if (this.roundIndex < 3 || this.rng.chance(0.6)) {
        let best = { x: h.x, y: h.y };
        let bestScore = -1;
        for (let i = 0; i < 12; i++) {
          const a = this.rng.range(0, TAU);
          const d = this.rng.range(420, 640);
          const p = this.clampToArena(h.x + Math.cos(a) * d, h.y + Math.sin(a) * d * 0.8, 80);
          let clear = Infinity;
          for (const pl of PILLARS) clear = Math.min(clear, Math.hypot(p.x - pl.x, p.y - pl.y) - pl.r);
          const score = Math.min(clear, 200) + Math.hypot(p.x - h.x, p.y - h.y) * 0.1;
          if (clear > 70 && score > bestScore) {
            bestScore = score;
            best = p;
          }
        }
        if (bestScore > 0) {
          this.prisoner = { id: this.nextId++, x: best.x, y: best.y, progress: 0 };
          this.events.emit('prisonerSpawn', { prisoner: this.prisoner });
        }
      }
    }
    const p = this.prisoner;
    if (!p || h.dead) return;
    if (dist2(p.x, p.y, h.x, h.y) <= 110 * 110) p.progress += dt / 2.5;
    else p.progress = Math.max(0, p.progress - dt * 0.3);
    if (p.progress >= 1) {
      p.progress = 1;
      this.prisoner = null;
      this.rescued++;
      this.stats.rescued++;
      this.fx({ kind: 'free', x: p.x, y: p.y, r: 120 });
      this.events.emit('prisonerFreed', { prisoner: p });
    }
  }

  /** Раунд кончился, а пленник так и сидит в клетке. */
  private losePrisoner(): void {
    if (!this.prisoner) return;
    this.events.emit('prisonerLost', { prisoner: this.prisoner });
    this.prisoner = null;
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
      if (this.aliveCount() === 0 || this.cleanupT > 12) this.endRound();
      return;
    }

    this.roundTime += dt;

    if (def.captain) {
      if (!this.captain) {
        this.endRound();
        return;
      }
    } else if (this.roundTime >= def.duration) {
      this.phase = 'cleanup';
      this.cleanupT = 0;
      this.losePrisoner();
      return;
    }
    this.stepPrisoner(dt, def);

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
      const at = this.spawnPoint(880);
      if (this.nextKind === 'cultist') {
        const n = Math.round(this.nextCost);
        for (let i = 0; i < n; i++) this.spawnNear('cultist', at.x, at.y, 90);
      } else {
        this.spawnEnemy(this.nextKind, at.x, at.y);
      }
      this.rollNext(def);
    }
    if (this.aliveCount() >= MAX_ALIVE) this.budget = Math.min(this.budget, this.nextCost);
  }

  private spawnRate(def: RoundDef): number {
    const span = def.duration > 0 ? def.duration : 60;
    const k = clamp(this.roundTime / span, 0, 1);
    return def.rate[0] + (def.rate[1] - def.rate[0]) * k;
  }

  private roundPower(def: RoundDef): number {
    return def.power * DIFFICULTIES[this.difficulty].power;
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
    this.roundIndex = index;
    const def = roundDef(index);
    this.roundTime = 0;
    this.phase = 'fight';
    this.squadsDone = 0;
    this.prisonerDone = false;
    this.prisoner = null;
    this.budget = def.captain ? 0 : 5;
    this.rollNext(def);
    this.events.emit('round', { index, def });
    if (def.captain) {
      const at = this.spawnPoint(760);
      const boss = this.spawnEnemy(def.captain, at.x, at.y);
      boss.cd = 2;
      this.captain = boss;
      this.events.emit('captainSpawn', { enemy: boss });
    }
  }

  private endRound(): void {
    const h = this.hero;
    this.losePrisoner();
    for (const e of this.enemies) if (!e.dead) this.killEnemy(e, false);
    for (const s of this.shots) s.dead = true;
    for (const t of this.teles) t.cancelled = true;
    // Опыт с поля забираем сразу, чтобы в лагерь прийти с полными очками.
    for (const o of this.orbs) {
      if (o.dead) continue;
      o.dead = true;
      if (o.heal > 0) this.healHero(h.maxHp * o.heal);
      else this.gainXp(o.xp);
    }
    for (const a of this.allies) {
      if (a.dead || a.kind === 'wolf') continue;
      a.dead = true;
      this.events.emit('allyGone', { ally: a });
    }
    this.zones.length = 0;
    this.queued.length = 0;
    const reward = Math.round((this.currentRound?.reward ?? 0) * (this.has('tithe') ? 1.4 : 1));
    h.gold += reward;
    const healed = this.healHero(h.maxHp * 0.2);
    if (healed > 0) this.events.emit('heal', { amount: healed });
    this.events.emit('roundEnd', { index: this.roundIndex, reward });
    this.sweep();
    this.openCamp(reward);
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
      warpRes: def.warpRes,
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
      stunUntil: -1,
      dazeUntil: -1,
      vulnUntil: -1,
      vulnAmt: 0,
      markUntil: -1,
      shredUntil: -1,
      shredAmt: 0,
      burnUntil: -1,
      burnDps: 0,
      bleedUntil: -1,
      bleedDps: 0,
      dotT: 0,
      kx: 0,
      ky: 0,
      cd2: this.rng.range(2, 4),
      guardUntil: -1,
      hasteUntil: -1,
      rage: false,
      atkAt: -9,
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
      const slowed = (this.time < e.slowUntil ? 1 - e.slowAmt : 1) * (this.time < e.hasteUntil ? ATK.apostle.haste : 1);

      // Горение и кровотечение.
      if (this.time < e.burnUntil || this.time < e.bleedUntil) {
        e.dotT -= dt;
        if (e.dotT <= 0) {
          e.dotT = 0.5;
          if (this.time < e.burnUntil) this.damageEnemy(e, e.burnDps * 0.5, 'phys', 'fire');
          if (!e.dead && this.time < e.bleedUntil) this.damageEnemy(e, e.bleedDps * 0.5, 'phys', 'dot');
          if (e.dead) continue;
        }
      }
      if (e.kx !== 0 || e.ky !== 0) {
        e.x += e.kx * dt;
        e.y += e.ky * dt;
        const decay = Math.exp(-9 * dt);
        e.kx *= decay;
        e.ky *= decay;
        if (Math.abs(e.kx) + Math.abs(e.ky) < 6) e.kx = e.ky = 0;
      }
      // Под «Взглядом Корвидов» враг живёт вдвое медленнее.
      const edt = this.time < e.dazeUntil ? dt * 0.5 : dt;

      if (this.time < e.stunUntil) {
        // Оглушён: стоит.
      } else if (this.time < e.fearUntil) {
        this.moveEnemy(e, -nx, -ny, e.speed * 1.15 * slowed, edt);
        e.facing = Math.atan2(-ny, -nx);
      } else {
        switch (e.kind) {
          case 'cultist':
            this.aiCultist(e, d, nx, ny, slowed, edt);
            break;
          case 'bolter':
            this.aiBolter(e, d, nx, ny, slowed, edt);
            break;
          case 'berserker':
            this.aiBerserker(e, d, nx, ny, slowed, edt);
            break;
          case 'kakophoni':
            this.aiKakophoni(e, d, nx, ny, slowed, edt);
            break;
          case 'terminator':
            this.aiTerminator(e, d, nx, ny, slowed, edt);
            break;
          case 'eidolon':
            this.aiEidolon(e, d, nx, ny, slowed, edt);
            break;
          case 'lucius':
            this.aiLucius(e, d, nx, ny, slowed, edt);
            break;
          case 'bomber':
            this.aiBomber(e, d, nx, ny, slowed, edt);
            break;
          case 'horror':
          case 'horror_mid':
          case 'horror_small':
            this.aiCultist(e, d, nx, ny, slowed, edt, ATK[e.kind], 'warp');
            break;
          case 'apostle':
            this.aiApostle(e, d, nx, ny, slowed, edt);
            break;
          case 'alpharius':
            this.aiAlpharius(e, d, nx, ny, slowed, edt);
            break;
          case 'decoy':
            this.aiDecoy(e, d, nx, ny, slowed, edt);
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

  private aiCultist(
    e: Enemy, d: number, nx: number, ny: number, slowed: number, dt: number,
    a: { dmg: number; range: number; every: number } = ATK.cultist, type: DamageType = 'phys',
  ): void {
    e.facing = Math.atan2(ny, nx);
    if (this.heroInTouch(e, d, a.range)) {
      e.cd -= dt;
      if (e.cd <= 0) {
        e.cd = a.every;
        e.atkAt = this.time;
        this.damageHero(a.dmg * e.power, type, e.x, e.y);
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
        size: a.range, half: a.half, dur: a.windup, dmg: a.dmg * e.power, push: 0, type: 'warp', owner: e,
      });
    }
  }

  /** Выпускает снаряд врага. */
  private enemyShot(x: number, y: number, ang: number, speed: number, dmg: number): void {
    const shot: Shot = { id: this.nextId++, x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, dmg, life: 2.4, dead: false };
    this.shots.push(shot);
    this.events.emit('shot', { shot });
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
    if (e.state === 'burst') {
      // Очередь из комби-болтера: стоит и стреляет туда, куда прицелился.
      e.t -= dt;
      if (e.t <= 0) {
        const ang = Math.atan2(e.ay, e.ax) + this.rng.range(-0.06, 0.06);
        this.enemyShot(e.x + e.ax * (e.r + 6), e.y + e.ay * (e.r + 6), ang, a.gunSpeed, a.gunDmg * e.power);
        e.atkAt = this.time;
        e.shotsLeft--;
        e.t = a.gunGap;
        if (e.shotsLeft <= 0) {
          e.state = 'move';
          e.cd2 = a.gunEvery * this.rng.range(0.85, 1.15);
        }
      }
      return;
    }
    e.facing = Math.atan2(ny, nx);
    e.cd -= dt;
    e.cd2 -= dt;
    if (d > this.hero.r + e.r + 4) this.moveEnemy(e, nx, ny, e.speed * slowed, dt);
    if (e.cd <= 0 && d < a.trigger + this.hero.r && !this.hero.leap) {
      e.state = 'windup';
      e.t = a.windup;
      e.atkAt = this.time;
      this.addTele({
        shape: 'circle', x: e.x, y: e.y, angle: 0,
        size: a.radius, half: 0, dur: a.windup, dmg: a.dmg * e.power, push: 0, owner: e,
      });
    } else if (e.cd2 <= 0 && d > a.gunMin && d < a.gunMax && !this.hero.leap) {
      e.state = 'burst';
      e.shotsLeft = a.gunShots;
      e.t = a.gunAim;
      e.ax = nx;
      e.ay = ny;
      this.addTele({ shape: 'line', x: e.x, y: e.y, angle: Math.atan2(ny, nx), size: 560, half: 5, dur: a.gunAim, dmg: 0, push: 0, owner: e });
    }
  }

  /** Капитан зовёт свиту на двух отметках здоровья и впадает в ярость на третьей. */
  private captainPhases(e: Enemy, rageAt: number, summon: () => void): void {
    const frac = e.hp / e.maxHp;
    if ((e.summons === 0 && frac < 0.66) || (e.summons === 1 && frac < 0.33)) {
      e.summons++;
      summon();
      this.events.emit('captainRoar', { enemy: e });
    }
    if (!e.rage && frac < rageAt) {
      e.rage = true;
      this.events.emit('captainRoar', { enemy: e });
      this.events.emit('squad', { label: 'Капитан в ярости!' });
    }
  }

  private aiEidolon(e: Enemy, d: number, nx: number, ny: number, slowed: number, dt: number): void {
    const a = ATK.eidolon;
    this.captainPhases(e, a.rageAt, () => {
      for (let i = 0; i < 3; i++) this.spawnNear('berserker', e.x, e.y, 150);
      for (let i = 0; i < 6; i++) this.spawnNear('cultist', e.x, e.y, 190);
    });
    // В ярости замахи короче.
    const fast = e.rage ? 0.85 : 1;
    const pause = e.rage ? a.ragePause : a.pause;

    if (e.state === 'windup') {
      e.t -= dt;
      if (e.t <= 0) {
        if (e.pending === 'dash') {
          e.state = 'dash';
          e.t = a.dashLen / a.dashSpeed;
          e.hitDone = false;
        } else {
          if (e.pending === 'nova') {
            // Какофония: кольцо снарядов, в ярости — два кольца вразбивку.
            const rings = e.rage ? 2 : 1;
            for (let r = 0; r < rings; r++) {
              const off = (r * Math.PI) / a.novaShots;
              for (let i = 0; i < a.novaShots; i++) {
                const ang = (i / a.novaShots) * TAU + off;
                this.enemyShot(e.x + Math.cos(ang) * e.r, e.y + Math.sin(ang) * e.r, ang, a.novaSpeed * (1 - r * 0.3), a.novaDmg * e.power);
              }
            }
          }
          e.state = 'move';
          e.cd = pause;
        }
        e.pending = '';
      }
      return;
    }
    if (e.state === 'burst') {
      // Соник-залп: круги падают туда, где герой стоит прямо сейчас.
      e.t -= dt;
      if (e.t <= 0) {
        const h = this.hero;
        this.addTele({
          shape: 'circle', x: h.x, y: h.y, angle: 0,
          size: a.barrageRadius, half: 0, dur: a.barrageFuse, dmg: a.barrageDmg * e.power, push: 0, type: 'warp', owner: e,
        });
        e.shotsLeft--;
        e.t = a.barrageGap;
        if (e.shotsLeft <= 0) {
          e.state = 'move';
          e.cd = pause;
        }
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
    const roll = this.rng.range(0, 1);
    e.atkAt = this.time;
    e.state = 'windup';
    if (d < a.swingRadius - 10 && roll < 0.7) {
      e.pending = 'swing';
      e.t = a.swingWindup * fast;
      this.addTele({
        shape: 'circle', x: e.x, y: e.y, angle: 0,
        size: a.swingRadius, half: 0, dur: e.t, dmg: a.swingDmg * e.power, push: 0, owner: e,
      });
    } else if (roll < 0.18 || (d < a.swingRadius - 10 && roll >= 0.7)) {
      e.pending = 'nova';
      e.t = a.novaWindup * fast;
      this.addTele({
        shape: 'circle', x: e.x, y: e.y, angle: 0,
        size: e.r + 60, half: 0, dur: e.t, dmg: a.novaDmg * e.power, push: 0, type: 'warp', owner: e,
      });
    } else if (roll < 0.42) {
      e.state = 'burst';
      e.pending = '';
      e.shotsLeft = a.barrageCount + (e.rage ? 2 : 0);
      e.t = 0.3;
    } else if (d < a.screamRange - 60 && roll < 0.72) {
      e.pending = 'scream';
      e.t = a.screamWindup * fast;
      this.addTele({
        shape: 'cone', x: e.x, y: e.y, angle: ang,
        size: a.screamRange, half: a.screamHalf, dur: e.t, dmg: a.screamDmg * e.power, push: a.screamPush, type: 'warp', owner: e,
      });
    } else {
      e.pending = 'dash';
      e.t = a.dashWindup * fast;
      e.ax = nx;
      e.ay = ny;
      this.addTele({
        shape: 'line', x: e.x, y: e.y, angle: ang,
        size: a.dashLen + e.r, half: a.dashWidth, dur: e.t, dmg: 0, push: 0, owner: e,
      });
    }
  }

  /** Люций отвечает на удар, пока стоит в стойке. */
  private riposte(e: Enemy): void {
    const a = ATK.lucius;
    e.guardUntil = -1;
    e.state = 'windup';
    e.pending = 'swing';
    e.t = a.riposteWindup;
    e.atkAt = this.time;
    this.fx({ kind: 'block', x: e.x, y: e.y });
    this.addTele({
      shape: 'circle', x: e.x, y: e.y, angle: 0,
      size: a.riposteRadius, half: 0, dur: a.riposteWindup, dmg: a.riposteDmg * e.power, push: 0, owner: e,
    });
  }

  private luciusLunge(e: Enemy, nx: number, ny: number, fast: number): void {
    const a = ATK.lucius;
    e.state = 'windup';
    e.pending = 'dash';
    e.t = a.lungeWindup * fast;
    e.ax = nx;
    e.ay = ny;
    e.facing = Math.atan2(ny, nx);
    e.atkAt = this.time;
    this.addTele({
      shape: 'line', x: e.x, y: e.y, angle: e.facing,
      size: a.lungeLen + e.r, half: a.lungeWidth, dur: e.t, dmg: 0, push: 0, owner: e,
    });
  }

  private aiLucius(e: Enemy, d: number, nx: number, ny: number, slowed: number, dt: number): void {
    const a = ATK.lucius;
    this.captainPhases(e, a.rageAt, () => {
      for (let i = 0; i < 2; i++) this.spawnNear('kakophoni', e.x, e.y, 160);
      for (let i = 0; i < 6; i++) this.spawnNear('cultist', e.x, e.y, 190);
    });
    const fast = e.rage ? 0.85 : 1;
    const pause = e.rage ? a.ragePause : a.pause;
    e.cd2 -= dt;

    if (e.state === 'windup') {
      e.t -= dt;
      if (e.t > 0) return;
      const done = e.pending;
      e.pending = '';
      if (done === 'dash') {
        e.state = 'dash';
        e.t = a.lungeLen / a.lungeSpeed;
        e.hitDone = false;
      } else if (done === 'whip' || done === 'dance') {
        // После кнута — круговой удар, после него — второй, шире.
        const second = done === 'dance';
        e.state = 'windup';
        e.pending = second ? 'dance2' : 'dance';
        e.t = (second ? a.dance2Windup : a.danceWindup) * fast;
        e.atkAt = this.time;
        this.addTele({
          shape: 'circle', x: e.x, y: e.y, angle: 0,
          size: second ? a.dance2Radius : a.danceRadius, half: 0, dur: e.t,
          dmg: (second ? a.dance2Dmg : a.danceDmg) * e.power, push: 0, owner: e,
        });
      } else {
        e.guardUntil = -1;
        e.state = 'move';
        e.cd = pause;
      }
      return;
    }
    if (e.state === 'dash') {
      this.moveEnemy(e, e.ax, e.ay, a.lungeSpeed, dt);
      if (!e.hitDone && this.heroInTouch(e, d, a.lungeWidth - e.r + 10)) {
        e.hitDone = true;
        this.damageHero(a.lungeDmg * e.power, 'phys', e.x, e.y);
      }
      e.t -= dt;
      if (e.t <= 0) {
        e.shotsLeft--;
        if (e.shotsLeft > 0) this.luciusLunge(e, nx, ny, fast * 0.8);
        else {
          e.state = 'move';
          e.cd = pause;
        }
      }
      return;
    }

    e.facing = Math.atan2(ny, nx);
    if (d > this.hero.r + e.r + 30) this.moveEnemy(e, nx, ny, e.speed * slowed, dt);
    e.cd -= dt;
    if (e.cd > 0 || this.hero.leap) return;

    const roll = this.rng.range(0, 1);
    e.atkAt = this.time;
    if (e.cd2 <= 0 && d < 320 && roll < 0.45) {
      // Стойка: стоит на месте и ждёт удара.
      e.cd2 = a.guardEvery;
      e.guardUntil = this.time + a.guardTime;
      e.state = 'windup';
      e.pending = 'guard';
      e.t = a.guardTime;
      this.fx({ kind: 'guard', x: e.x, y: e.y, r: 110 });
    } else if (d < a.danceRadius - 30) {
      e.state = 'windup';
      e.pending = 'whip';
      e.t = 0.01;
    } else if (d < a.whipRange - 40 && roll < 0.6) {
      e.state = 'windup';
      e.pending = 'whip';
      e.t = a.whipWindup * fast;
      this.addTele({
        shape: 'cone', x: e.x, y: e.y, angle: e.facing,
        size: a.whipRange, half: a.whipHalf, dur: e.t, dmg: a.whipDmg * e.power, push: -a.whipPull, owner: e,
      });
    } else {
      e.shotsLeft = a.lungeCount + (e.rage ? 1 : 0);
      this.luciusLunge(e, nx, ny, fast);
    }
  }

  /** Враги не слипаются в одну точку и не стоят внутри героя. */
  // ── по мотивам «Балагана безумия»

  /** Смертник: добежал, замер, взорвался. Взрыв бьёт и своих; оглушение сбивает запал. */
  private aiBomber(e: Enemy, d: number, nx: number, ny: number, slowed: number, dt: number): void {
    const a = ATK.bomber;
    if (e.state === 'windup') {
      e.t -= dt;
      if (e.t <= 0) {
        e.spent = true;
        this.fx({ kind: 'boom', x: e.x, y: e.y, r: a.radius });
        for (const o of this.enemiesIn(e.x, e.y, a.radius)) if (o !== e) this.damageEnemy(o, a.dmg * e.power, 'phys', 'dot');
        this.killEnemy(e, true);
      }
      return;
    }
    e.facing = Math.atan2(ny, nx);
    if (d <= this.hero.r + e.r + a.trigger && !this.hero.leap) {
      e.state = 'windup';
      // Метка срабатывает на шаг раньше, чем смертник исчезает: иначе она погасла бы вместе с ним.
      e.t = a.windup + 0.05;
      e.atkAt = this.time;
      this.addTele({ shape: 'circle', x: e.x, y: e.y, angle: 0, size: a.radius, half: 0, dur: a.windup, dmg: a.dmg * e.power, push: 0, owner: e });
    } else {
      this.moveEnemy(e, nx, ny, e.speed * slowed, dt);
    }
  }

  /** Тёмный апостол: держится позади, ускоряет соседей и роняет литанию под ноги герою. */
  private aiApostle(e: Enemy, d: number, nx: number, ny: number, slowed: number, dt: number): void {
    const a = ATK.apostle;
    // Аура работает сразу, без общего стартового таймера.
    e.cd2 = Math.min(e.cd2, 0.4) - dt;
    if (e.cd2 <= 0) {
      e.cd2 = 0.4;
      this.grid.query(e.x, e.y, a.aura, (o) => {
        if (o === e || o.dead || o.def.boss || o.kind === 'apostle') return;
        if (dist2(o.x, o.y, e.x, e.y) <= a.aura * a.aura) o.hasteUntil = this.time + 0.7;
      });
    }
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
    else if (d < a.keep - 110) this.moveEnemy(e, -nx, -ny, e.speed * 0.7 * slowed, dt);
    e.cd -= dt;
    if (e.cd <= 0 && d < a.range && !this.hero.leap) {
      e.state = 'windup';
      e.t = 0.5;
      e.atkAt = this.time;
      this.addTele({
        shape: 'circle', x: this.hero.x, y: this.hero.y, angle: 0,
        size: a.radius, half: 0, dur: a.fuse, dmg: a.dmg * e.power, push: 0, type: 'warp', owner: e,
      });
    }
  }

  /** Гидра: настоящий и два двойника встают вокруг героя — кто есть кто, не видно. */
  private hydra(e: Enemy): void {
    const a = ATK.alpharius;
    const h = this.hero;
    this.interrupt(e);
    e.pending = '';
    e.cd = 1.3;
    const total = a.decoys + 1;
    const base = this.rng.range(0, TAU);
    const real = this.rng.int(0, total - 1);
    for (let i = 0; i < total; i++) {
      const ang = base + (i / total) * TAU;
      const p = this.clampToArena(h.x + Math.cos(ang) * 270, h.y + Math.sin(ang) * 270, e.r);
      this.fx({ kind: 'blink', x: e.x, y: e.y, x2: p.x, y2: p.y });
      if (i === real) {
        e.x = p.x;
        e.y = p.y;
      } else {
        const decoy = this.spawnEnemy('decoy', p.x, p.y);
        decoy.cd = 1.3;
      }
    }
    this.events.emit('squad', { label: 'Гидра! Бей двойников' });
  }

  /** Капитан Альфа-Легиона дерётся приёмами героев: рывок, удар конусом, круговой удар, залп. */
  private aiAlpharius(e: Enemy, d: number, nx: number, ny: number, slowed: number, dt: number): void {
    const a = ATK.alpharius;
    this.captainPhases(e, a.rageAt, () => this.hydra(e));
    const fast = e.rage ? 0.85 : 1;
    const pause = e.rage ? a.ragePause : a.pause;

    if (e.state === 'windup') {
      e.t -= dt;
      if (e.t <= 0) {
        if (e.pending === 'dash') {
          e.state = 'dash';
          e.t = a.dashLen / a.dashSpeed;
          e.hitDone = false;
        } else {
          if (e.pending === 'nova') {
            const base = Math.atan2(e.ay, e.ax);
            const n = a.volleyShots + (e.rage ? 2 : 0);
            for (let i = 0; i < n; i++) {
              const ang = base + (i / (n - 1) - 0.5) * a.volleySpread;
              this.enemyShot(e.x + Math.cos(ang) * e.r, e.y + Math.sin(ang) * e.r, ang, a.volleySpeed, a.volleyDmg * e.power);
            }
          }
          e.state = 'move';
          e.cd = pause;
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
        this.hero.kx += e.ax * 320;
        this.hero.ky += e.ay * 320;
      }
      e.t -= dt;
      if (e.t <= 0) {
        e.state = 'move';
        e.cd = pause * 0.7;
      }
      return;
    }

    e.facing = Math.atan2(ny, nx);
    if (d > this.hero.r + e.r + 20) this.moveEnemy(e, nx, ny, e.speed * slowed, dt);
    e.cd -= dt;
    if (e.cd > 0 || this.hero.leap) return;

    const ang = Math.atan2(ny, nx);
    const roll = this.rng.range(0, 1);
    e.atkAt = this.time;
    e.state = 'windup';
    e.ax = nx;
    e.ay = ny;
    if (d < a.spinRadius - 10 && roll < 0.6) {
      e.pending = 'swing';
      e.t = a.spinWindup * fast;
      this.addTele({ shape: 'circle', x: e.x, y: e.y, angle: 0, size: a.spinRadius, half: 0, dur: e.t, dmg: a.spinDmg * e.power, push: 0, owner: e });
    } else if (d < a.coneRange - 50 && roll < 0.8) {
      e.pending = 'scream';
      e.t = a.coneWindup * fast;
      this.addTele({
        shape: 'cone', x: e.x, y: e.y, angle: ang,
        size: a.coneRange, half: a.coneHalf, dur: e.t, dmg: a.coneDmg * e.power, push: a.conePush, owner: e,
      });
    } else if (roll < 0.45) {
      e.pending = 'nova';
      e.t = a.volleyWindup * fast;
      this.addTele({ shape: 'line', x: e.x, y: e.y, angle: ang, size: 520, half: 5, dur: e.t, dmg: 0, push: 0, owner: e });
    } else {
      e.pending = 'dash';
      e.t = a.dashWindup * fast;
      this.addTele({ shape: 'line', x: e.x, y: e.y, angle: ang, size: a.dashLen + e.r, half: a.dashWidth, dur: e.t, dmg: 0, push: 0, owner: e });
    }
  }

  /** Двойник: слабый, но бьёт по кругу, как настоящий. */
  private aiDecoy(e: Enemy, d: number, nx: number, ny: number, slowed: number, dt: number): void {
    const a = ATK.alpharius;
    if (e.state === 'windup') {
      e.t -= dt;
      if (e.t <= 0) {
        e.state = 'move';
        e.cd = a.decoyEvery * this.rng.range(0.85, 1.15);
      }
      return;
    }
    e.facing = Math.atan2(ny, nx);
    if (d > this.hero.r + e.r + 20) this.moveEnemy(e, nx, ny, e.speed * slowed, dt);
    e.cd -= dt;
    if (e.cd <= 0 && d < a.decoyRadius - 10 && !this.hero.leap) {
      e.state = 'windup';
      e.t = a.decoyWindup;
      e.atkAt = this.time;
      this.addTele({ shape: 'circle', x: e.x, y: e.y, angle: 0, size: a.decoyRadius, half: 0, dur: a.decoyWindup, dmg: a.decoyDmg * e.power, push: 0, owner: e });
    }
  }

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
        hitHero = this.damageHero(t.dmg, t.type ?? 'phys', t.x, t.y);
        if (hitHero && t.push !== 0) {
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
    for (const z of this.zones) {
      if (this.time >= z.until || z.kind === 'banner') continue;
      if (z.kind === 'mine') {
        this.stepMine(z, dt);
        continue;
      }
      z.tick -= dt;
      const tick = z.tick <= 0;
      if (tick) z.tick = 0.5;
      if (!tick && z.slow <= 0 && z.kind !== 'rift') continue;
      for (const e of this.enemies) {
        if (e.dead) continue;
        const reach = z.r + e.r;
        if (dist2(e.x, e.y, z.x, z.y) > reach * reach) continue;
        if (z.slow > 0) this.slow(e, z.slow, 0.3);
        if (z.kind === 'rift' && !e.def.boss) {
          // Разлом затягивает врагов к центру.
          const dx = z.x - e.x;
          const dy = z.y - e.y;
          const d = Math.hypot(dx, dy) || 1;
          if (d > 12) {
            e.x += (dx / d) * 70 * dt;
            e.y += (dy / d) * 70 * dt;
          }
        }
        if (tick && z.dps > 0) {
          if (z.kind === 'rift') this.damageEnemy(e, z.dps * 0.5, 'warp', 'item');
          else if (z.kind === 'fire') this.damageEnemy(e, z.dps * 0.5, 'phys', 'fire');
          else this.damageEnemy(e, z.dps * 0.5, 'pure', 'dot');
        }
      }
    }
  }

  /** Мина ждёт, пока на неё наступят, и взрывается по области. */
  private stepMine(z: Zone, dt: number): void {
    if (z.tick > 0) {
      z.tick -= dt;
      return;
    }
    let stepped = false;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const reach = z.r + e.r;
      if (dist2(e.x, e.y, z.x, z.y) <= reach * reach) {
        stepped = true;
        break;
      }
    }
    if (!stepped) return;
    z.until = this.time;
    const blast = z.blast ?? 120;
    this.fx({ kind: 'boom', x: z.x, y: z.y, r: blast });
    for (const e of this.enemiesIn(z.x, z.y, blast)) {
      this.damageEnemy(e, z.dps, 'phys', 'ability');
      this.burn(e, z.dps * 0.08, 3);
      if (z.stun) this.stun(e, z.stun);
    }
  }

  private stepOrbs(dt: number): void {
    const h = this.hero;
    if (h.dead) return;
    const magnet = h.pickup;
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
          if (o.heal > 0) {
            const healed = this.healHero(h.maxHp * o.heal);
            if (healed > 0) this.events.emit('heal', { amount: healed });
            continue;
          }
          this.events.emit('pickup', { xp: o.xp });
          this.gainXp(o.xp);
          if (this.passive('harvest')) {
            const dmg = this.pv('harvest') + 3 * h.level;
            this.fx({ kind: 'nova', x: h.x, y: h.y, r: 95 });
            for (const e of this.enemiesIn(h.x, h.y, 95)) this.damageEnemy(e, dmg, 'phys', 'item');
          }
        }
      }
    }
  }

  private sweep(): void {
    compact(this.enemies);
    compact(this.shots);
    compact(this.heroShots);
    compact(this.allies);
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
