import * as Phaser from 'phaser';
import { clamp } from '../core/math';
import type { AbilitySlot, DamageType } from '../data/heroes';
import { ARENA, PILLARS } from '../data/rounds';
import type { AudioKit } from '../platform/audio';
import { haptic } from '../platform/telegram';
import type { Aim, Ally, Enemy, Fx, HeroShot, MoveInput, Orb, Shot, Telegraph, World } from '../sim/World';
import { BODY, UNITS, type UnitArt } from './art';
import { Rig, rigOf, type ArmOut, type AttackMode, type RigOut } from './rig';
import { SS, buildTextures } from './textures';

/** Высота видимой области в игровых единицах. Ширина зависит от экрана. */
export const VIEW_H = 560;
const MIN_VIEW_W = 900;
/** Картинки крупнее круга столкновений, чтобы читаться на телефоне. */
const HERO_VIS = 1.3;
const UNIT_VIS = 1.25;
const STEP = 1 / 60;

/** Цвет цифр и вспышек по виду урона. */
const TYPE_COLOR: Record<DamageType, string> = { phys: '#ffffff', warp: '#c79bff', pure: '#ffe27a' };
const TYPE_TINT: Record<DamageType, number> = { phys: 0xffe2b0, warp: 0x9a7aff, pure: 0xfff2b0 };

/** Всё, что сцене нужно знать о внешнем мире. */
export interface SceneBridge {
  world(): World;
  input(): MoveInput;
  aim(): { slot: AbilitySlot; aim: Aim } | null;
  paused(): boolean;
  audio: AudioKit;
  onFrame(): void;
}

interface UnitView {
  body: Phaser.GameObjects.Image;
  shadow: Phaser.GameObjects.Image;
  key: string;
  /** Какая картинка сейчас показана: стойка или удар. */
  frame: string;
  tinted: number;
  /** Под юнитом ободок, а не тень. */
  ring?: boolean;
  /** Анимация по слоям: походка, удар, реакция. */
  rig: Rig;
  /** Ступни под корпусом. Нет — юнит парит или стоит. */
  feet: Feet | null;
  /** Оружие отдельным слоем — по картинке на руку. Нет — оружие нарисовано на теле. */
  arms: Arms | null;
  /** Что было в прошлом кадре — чтобы поймать начало замаха, удар и выстрел. */
  wasWindup: boolean;
  atkSeen: number;
  shots: number;
}

type Feet = [Phaser.GameObjects.Image, Phaser.GameObjects.Image];

/** Картинка оружия с кистью. Точка опоры — хват. */
interface ArmView {
  img: Phaser.GameObjects.Image;
  key: string;
  art: UnitArt;
  /** Размер относительно тела. */
  k: number;
}
type Arms = ArmView[];

/** След клинка: лента между кончиком и серединой оружия, тает за доли секунды. */
interface Trail {
  pts: Array<{ x0: number; y0: number; x1: number; y1: number; t: number }>;
  color: number;
  /** Прошлое положение корпуса — чтобы дорисовать дугу между кадрами. */
  lx: number;
  ly: number;
  lrot: number;
  live: boolean;
  /** Какая рука вела след в прошлом кадре. */
  arm?: number;
}
const TRAIL_LIFE = 0.16;

/** Картинка зоны на земле (огонь, лужа, разлом, знамя). */
interface ZoneView {
  img: Phaser.GameObjects.Image;
  key: string;
}

interface FloatText {
  text: Phaser.GameObjects.Text;
  t: number;
  dur: number;
  vx: number;
  vy: number;
}

/** Короткая вспышка на земле или в воздухе: линия, молния, конус, след сработавшей зоны врага. */
interface Shape {
  kind: 'beam' | 'cone' | 'tele';
  x: number;
  y: number;
  x2: number;
  y2: number;
  r: number;
  angle: number;
  half: number;
  color: number;
  w: number;
  t: number;
  dur: number;
  pts: number[] | null;
  tele: Telegraph | null;
}

/** Какая картинка у какой зоны на земле. */
const ZONE_ART: Record<string, string> = { fire: 'u_flame', pool: 'u_bloodpool', rift: 'u_rift', banner: 'u_banner', mine: 'u_grenade' };
/** Союзники без своей картинки: чью рисовать и каким оттенком. */
const ALLY_ART: Record<string, { art: string; tint?: number }> = {
  tarantul: { art: 'turret' },
  justaerin: { art: 'terminator', tint: 0xb8d4ff },
  castellax: { art: 'terminator', tint: 0xff9a5a },
};

const D = { ground: 0, decal: 1, zone: 2, tele: 3, orb: 4, shadow: 5, feet: 6, unit: 10, heroArm: 10.5, hero: 11, arm: 11.5, top: 13, shot: 14, fx: 15, bars: 16, text: 17 } as const;

/** Оттенок врага по состоянию: 1 удар, 2 страх, 3 замедление, 4 замах, 5 оглушение, 6 огонь, 7 уязвимость, 8 стойка, 9 ярость. */
const STATE_TINT = [0, 0x9a8a80, 0xfff08a, 0x9ac0ff, 0xffb0a0, 0x8f96b8, 0xffa860, 0xd0a0ff, 0xfff6d0, 0xff9a9a];

/** Перемножает два цвета: сапоги берут оттенок юнита. */
function mulColor(a: number, b: number): number {
  const r = (((a >> 16) & 255) * ((b >> 16) & 255)) / 255;
  const g = (((a >> 8) & 255) * ((b >> 8) & 255)) / 255;
  const bl = ((a & 255) * (b & 255)) / 255;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
}

export class GameScene extends Phaser.Scene {
  private bridge!: SceneBridge;
  private art: Record<string, HTMLImageElement> = {};
  private world!: World;
  private unsub: Array<() => void> = [];
  private acc = 0;
  private hitStop = 0;
  private lastStop = -9;
  private clock = 0;
  /** Пленник в клетке: картинка и чей он. */
  private prisonerView: { id: number; img: Phaser.GameObjects.Image; key: string } | null = null;

  private enemyViews = new Map<number, UnitView & { e: Enemy }>();
  private allyViews = new Map<number, UnitView & { a: Ally }>();
  private shotViews = new Map<number, Phaser.GameObjects.Image>();
  private heroShotViews = new Map<number, { img: Phaser.GameObjects.Image; key: string }>();
  private zoneViews = new Map<number, ZoneView>();
  private skullImg!: Phaser.GameObjects.Image;
  private skullShadow!: Phaser.GameObjects.Image;
  private psyOrbs: Phaser.GameObjects.Image[] = [];
  private crucible: Phaser.GameObjects.Image[] = [];
  private orbViews = new Map<number, { img: Phaser.GameObjects.Image; key: string }>();
  private pools = new Map<string, Phaser.GameObjects.Image[]>();
  private decals: Phaser.GameObjects.Image[] = [];
  private decalNext = 0;
  private floats: FloatText[] = [];
  private textPool: Phaser.GameObjects.Text[] = [];
  private shapes: Shape[] = [];
  private numbersThisFrame = 0;
  private sparksThisFrame = 0;

  private zoneGfx!: Phaser.GameObjects.Graphics;
  private teleGfx!: Phaser.GameObjects.Graphics;
  private barGfx!: Phaser.GameObjects.Graphics;
  private aimGfx!: Phaser.GameObjects.Graphics;
  private fxGfx!: Phaser.GameObjects.Graphics;
  private blood!: Phaser.GameObjects.Particles.ParticleEmitter;
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
  private dust!: Phaser.GameObjects.Particles.ParticleEmitter;
  private embers!: Phaser.GameObjects.Particles.ParticleEmitter;

  private heroBody!: Phaser.GameObjects.Image;
  private heroShadow!: Phaser.GameObjects.Image;
  private heroRing!: Phaser.GameObjects.Image;
  private heroGlow!: Phaser.GameObjects.Image;
  private heroKey = '';
  private heroFrame = '';
  private heroRig!: Rig;
  private heroFeet!: Feet;
  private heroArms: Arms | null = null;
  private heroTrail: Trail = { pts: [], color: 0xffffff, lx: 0, ly: 0, lrot: 0, live: false };
  private trails = new Map<number, Trail>();
  private trailGfx!: Phaser.GameObjects.Graphics;
  private wasAir = false;
  private deadT = 0;
  /** Время с последнего удара — для доводки взмаха. */
  private sinceAttack = 9;
  private spinLeft = 0;
  private trailT = 0;
  private camX = 0;
  private camY = 0;
  /** Анимация героя: шаги, вспышка каста, отдача от удара по нему. */

  constructor() {
    super('game');
  }

  init(data: { bridge: SceneBridge; art: Record<string, HTMLImageElement> }): void {
    this.bridge = data.bridge;
    this.art = data.art;
  }

  create(): void {
    for (const [key, img] of Object.entries(this.art)) {
      if (!this.textures.exists(key)) this.textures.addImage(key, img);
    }
    buildTextures(this);
    const cam = this.cameras.main;
    cam.setBackgroundColor('#080706');
    cam.setBounds(0, 0, ARENA.width, ARENA.height);

    // Земля и стены арены.
    this.add
      .tileSprite(ARENA.width / 2, ARENA.height / 2, ARENA.width, ARENA.height, 'ground')
      .setTileScale(0.7, 0.7)
      .setDepth(D.ground);
    const walls = this.add.graphics().setDepth(D.ground);
    const w = ARENA.wall;
    walls.fillStyle(0x0b0a09, 1);
    walls.fillRect(0, 0, ARENA.width, w);
    walls.fillRect(0, ARENA.height - w, ARENA.width, w);
    walls.fillRect(0, 0, w, ARENA.height);
    walls.fillRect(ARENA.width - w, 0, w, ARENA.height);
    walls.lineStyle(6, 0x6a6257, 1);
    walls.strokeRect(w, w, ARENA.width - w * 2, ARENA.height - w * 2);
    walls.lineStyle(2, 0x000000, 0.6);
    walls.strokeRect(w + 5, w + 5, ARENA.width - w * 2 - 10, ARENA.height - w * 2 - 10);

    for (const p of PILLARS) {
      this.add.image(p.x + 10, p.y + 14, 'shadow').setScale((p.r * 3) / 64 / SS).setDepth(D.shadow).setAlpha(0.95);
      const u = UNITS.pillar;
      this.add
        .image(p.x, p.y, 'u_pillar')
        .setOrigin(u.ox, u.oy)
        .setScale((p.r * 1.06) / BODY)
        .setRotation(Math.round((p.x * 0.01) % 4) * (Math.PI / 2))
        .setDepth(D.top);
    }

    this.zoneGfx = this.add.graphics().setDepth(D.zone);
    this.teleGfx = this.add.graphics().setDepth(D.tele);
    this.aimGfx = this.add.graphics().setDepth(D.tele + 1);
    this.barGfx = this.add.graphics().setDepth(D.bars);
    this.fxGfx = this.add.graphics().setDepth(D.fx).setBlendMode(Phaser.BlendModes.ADD);
    this.trailGfx = this.add.graphics().setDepth(D.hero + 1).setBlendMode(Phaser.BlendModes.ADD);

    this.blood = this.add
      .particles(0, 0, 'dot', {
        speed: { min: 60, max: 300 },
        lifespan: { min: 220, max: 520 },
        scale: { start: 0.55, end: 0 },
        tint: [0x8a0f0f, 0xb31515, 0x5e0808, 0xd02020],
        emitting: false,
      })
      .setDepth(D.fx);
    this.sparks = this.add
      .particles(0, 0, 'glow', {
        speed: { min: 80, max: 380 },
        lifespan: { min: 140, max: 360 },
        scale: { start: 0.28, end: 0 },
        tint: [0xffe9a0, 0xffb040, 0xffffff],
        blendMode: 'ADD',
        emitting: false,
      })
      .setDepth(D.fx);
    this.dust = this.add
      .particles(0, 0, 'glow', {
        speed: { min: 40, max: 220 },
        lifespan: { min: 300, max: 700 },
        scale: { start: 0.5, end: 0.9 },
        alpha: { start: 0.35, end: 0 },
        tint: [0x8a7d6a, 0x5e5548],
        emitting: false,
      })
      .setDepth(D.decal + 1);
    this.embers = this.add
      .particles(0, 0, 'glow', {
        speed: { min: 10, max: 70 },
        angle: { min: 240, max: 300 },
        lifespan: { min: 250, max: 600 },
        scale: { start: 0.42, end: 0 },
        tint: [0xff7a1a, 0xffc040, 0xff4010],
        blendMode: 'ADD',
        emitting: false,
      })
      .setDepth(D.fx);

    // Герой.
    this.heroShadow = this.add.image(0, 0, 'shadow').setDepth(D.shadow);
    this.heroRing = this.add.image(0, 0, 'heroRing').setDepth(D.shadow);
    this.heroGlow = this.add.image(0, 0, 'glow').setBlendMode(Phaser.BlendModes.ADD).setDepth(D.shadow).setVisible(false);
    this.heroBody = this.add.image(0, 0, 'u_kharn').setDepth(D.hero);
    this.heroFeet = [this.add.image(0, 0, 'foot').setDepth(D.feet), this.add.image(0, 0, 'foot').setDepth(D.feet)];

    // Вещи, которые летают рядом с героем.
    this.skullShadow = this.add.image(0, 0, 'shadow').setDepth(D.shadow).setAlpha(0.5).setVisible(false);
    this.skullImg = this.add.image(0, 0, 'u_servoskull').setDepth(D.top).setScale(44 / 96).setVisible(false);
    for (let i = 0; i < 3; i++) {
      this.psyOrbs.push(this.add.image(0, 0, 'u_psyorb').setDepth(D.top).setBlendMode(Phaser.BlendModes.ADD).setVisible(false));
    }
    for (let i = 0; i < 8; i++) {
      this.crucible.push(this.add.image(0, 0, 'u_flame').setDepth(D.zone).setBlendMode(Phaser.BlendModes.ADD).setVisible(false));
    }

    this.scale.on('resize', this.applyZoom, this);
    this.applyZoom();
    this.bind(this.bridge.world());
  }

  private applyZoom(): void {
    const cam = this.cameras.main;
    const gw = this.scale.width;
    const gh = this.scale.height;
    cam.setSize(gw, gh);
    cam.setZoom(Math.min(gh / VIEW_H, gw / MIN_VIEW_W));
  }

  // ───────────────────────── привязка к миру ─────────────────────────

  /** Подключает сцену к новому забегу и убирает всё от прошлого. */
  bind(world: World): void {
    for (const off of this.unsub) off();
    this.unsub = [];
    for (const v of this.enemyViews.values()) this.releaseUnit(v);
    this.enemyViews.clear();
    for (const v of this.allyViews.values()) this.releaseUnit(v);
    this.allyViews.clear();
    for (const s of this.shotViews.values()) this.release('bolt', s);
    this.shotViews.clear();
    for (const s of this.heroShotViews.values()) this.release(s.key, s.img);
    this.heroShotViews.clear();
    for (const z of this.zoneViews.values()) this.release(z.key, z.img);
    this.zoneViews.clear();
    for (const o of this.orbViews.values()) this.release(o.key, o.img);
    this.orbViews.clear();
    for (const d of this.decals) d.setVisible(false);
    for (const f of this.floats) {
      f.text.setVisible(false);
      this.textPool.push(f.text);
    }
    this.floats = [];
    this.shapes = [];
    this.acc = 0;
    this.hitStop = 0;
    this.sinceAttack = 9;
    this.spinLeft = 0;

    this.world = world;
    const h = world.hero;
    this.camX = h.x;
    this.camY = h.y;
    this.heroRig = new Rig(rigOf(h.def.id), h.x, h.y, h.facing, 1);
    for (const f of this.heroFeet) f.setTint(this.heroRig.p.footTint).setVisible(this.heroRig.p.feet);
    this.releaseArms(this.heroArms);
    this.heroArms = this.makeArms(this.heroRig, D.heroArm);
    this.heroTrail.pts.length = 0;
    this.heroTrail.live = false;
    this.heroTrail.color = this.heroRig.p.trail;
    this.trails.clear();
    this.wasAir = false;
    this.deadT = 0;
    this.heroFrame = '';
    this.setHeroFrame(false);
    this.heroRing.setScale((h.r * 1.55) / 40 / SS);

    const audio = this.bridge.audio;
    const ev = world.events;
    const on = this.unsub;

    on.push(ev.on('spawn', ({ enemy }) => this.addEnemy(enemy)));
    on.push(
      ev.on('kill', ({ enemy, silent }) => {
        const v = this.enemyViews.get(enemy.id);
        if (!v) return;
        this.enemyViews.delete(enemy.id);
        if (silent) {
          this.releaseUnit(v);
          return;
        }
        const big = enemy.r > 24;
        this.blood.explode(big ? 26 : 9, enemy.x, enemy.y);
        this.addDecal(enemy.x, enemy.y, enemy.r);
        audio.play('kill');
        if (big) {
          this.cameras.main.shake(160, 0.006);
          this.stop(0.05);
        }
        v.shadow.setVisible(false);
        this.trails.delete(enemy.id);
        if (v.feet) this.tweens.add({ targets: v.feet, alpha: 0, duration: 220 });
        // Оружие вылетает из рук и гаснет.
        for (const a of v.arms ?? []) {
          const fly = Math.atan2(enemy.y - h.y, enemy.x - h.x) + (Math.random() - 0.5) * 1.6;
          a.img.setTint(0x8a6a60).setTintMode(Phaser.TintModes.MULTIPLY);
          this.tweens.add({
            targets: a.img,
            x: a.img.x + Math.cos(fly) * 34,
            y: a.img.y + Math.sin(fly) * 34,
            rotation: a.img.rotation + (Math.random() < 0.5 ? -2.4 : 2.4),
            alpha: 0,
            duration: 420,
            ease: 'Cubic.easeOut',
          });
        }
        // Смерть в три приёма: вспышка и рывок назад от удара → тело крутит и валит на землю → удар о землю, пыль, темнеет и тает.
        const body = v.body;
        const s0 = body.scale;
        const side = enemy.id % 2 ? 1 : -1;
        const hero = this.world.hero;
        const away = Math.atan2(enemy.y - hero.y, enemy.x - hero.x);
        const far = big ? 14 : 22;
        body.setTint(0xb0a090).setTintMode(Phaser.TintModes.ADD).setDepth(D.unit - 1);
        this.tweens.add({
          targets: body,
          x: body.x + Math.cos(away) * far * 0.35,
          y: body.y + Math.sin(away) * far * 0.35,
          rotation: body.rotation - side * 0.25,
          scale: s0 * 1.12,
          duration: 60,
          ease: 'Quad.easeOut',
          onComplete: () => {
            body.setTint(0x8a6a60).setTintMode(Phaser.TintModes.MULTIPLY);
            this.tweens.add({
              targets: body,
              x: body.x + Math.cos(away) * far * 0.65,
              y: body.y + Math.sin(away) * far * 0.65,
              rotation: body.rotation + side * 1.35,
              scale: s0 * 0.84,
              duration: big ? 340 : 240,
              ease: 'Cubic.easeIn',
              onComplete: () => {
                // Упал: тело чуть подпрыгивает от земли и замирает.
                body.setTint(0x6a4a44);
                this.dust.explode(big ? 8 : 3, body.x, body.y);
                if (big) this.cameras.main.shake(90, 0.004);
                this.tweens.add({
                  targets: body,
                  scale: s0 * 0.9,
                  rotation: body.rotation + side * 0.12,
                  duration: 70,
                  yoyo: true,
                  ease: 'Quad.easeOut',
                  onComplete: () => {
                    this.tweens.add({ targets: body, alpha: 0, delay: big ? 500 : 250, duration: 380, onComplete: () => this.releaseUnit(v) });
                  },
                });
              },
            });
          },
        });
      }),
    );
    on.push(
      ev.on('hit', ({ enemy, amount, crit, type, src }) => {
        const tick = src === 'dot' || src === 'fire';
        if (!tick) {
          this.blood.explode(crit ? 7 : 3, enemy.x, enemy.y);
          audio.play(crit ? 'crit' : 'hit');
          // Враг отшатывается от удара — тем сильнее, чем больнее.
          const v = this.enemyViews.get(enemy.id);
          const away = Math.atan2(enemy.y - h.y, enemy.x - h.x);
          if (v) v.rig.hurt(away, crit ? 1.6 : clamp(0.6 + amount / Math.max(1, enemy.maxHp), 0.6, 1.4));
          if (src === 'attack' && this.sparksThisFrame < 4) {
            // Росчерк в месте попадания — по ходу клинка у рубящих, вдоль выстрела у стрелков.
            this.sparksThisFrame++;
            const cut = h.def.shotSpeed ? away : away + this.heroRig.swingSide * 1.35;
            this.hitSpark(enemy.x - Math.cos(away) * enemy.r * 0.5, enemy.y - Math.sin(away) * enemy.r * 0.5, cut, crit ? 1.5 : 1, crit ? 0xffd23a : TYPE_TINT[type]);
          }
        }
        if (this.numbersThisFrame >= (tick ? 4 : 9)) return;
        this.numbersThisFrame++;
        const color = src === 'fire' ? '#ff9a3a' : TYPE_COLOR[type];
        const text = crit ? `${Math.round(amount)}!` : String(Math.round(amount));
        this.floatText(enemy.x, enemy.y - enemy.r - 6, text, color, tick ? 16 : crit ? 31 : 21);
      }),
    );
    on.push(
      ev.on('swingStart', ({ angle, dur }) => {
        this.heroRig.windup(dur, angle);
        if (!h.def.shotSpeed) audio.play('swing');
      }),
    );
    on.push(
      ev.on('heroAttack', ({ angle, crit, hits, ranged }) => {
        this.sinceAttack = 0;
        const rig = this.heroRig;
        rig.strike(angle);
        if (ranged) {
          // Вспышка — на конце ствола или посоха.
          const k = (h.r * HERO_VIS) / BODY;
          let tx: number;
          let ty: number;
          if (this.heroArms?.[0]) {
            const tip = this.armPoint(this.heroArms[0], rig.out.arms[0], k, 1);
            tx = tip.x;
            ty = tip.y;
          } else {
            const u = UNITS[`${h.def.id}_atk`] ?? UNITS[h.def.id];
            const ux = (u.tx ?? BODY * 2.6) * k;
            const uy = (u.ty ?? 0) * k;
            tx = h.x + Math.cos(angle) * ux - Math.sin(angle) * uy;
            ty = h.y + Math.sin(angle) * ux + Math.cos(angle) * uy;
          }
          this.sparks.explode(4, tx, ty);
          this.muzzle(tx, ty, angle, h.def.attackType === 'warp' ? 1.5 : 1.2, TYPE_TINT[h.def.attackType]);
          audio.play('psi');
          return;
        }
        const tint = crit ? 0xffd23a : 0xffffff;
        const reach = (h.def.attackRange + 22) / 134;
        if (rig.swingMode === 'thrust') {
          // Укол: узкий росчерк вперёд, а не серп.
          const len = h.def.attackRange + 26;
          this.beam(h.x + Math.cos(angle) * h.r, h.y + Math.sin(angle) * h.r, h.x + Math.cos(angle) * len, h.y + Math.sin(angle) * len, tint, 7, 0.13);
          this.slashFx(h.x, h.y, angle, reach * 0.8, tint, 130);
        } else {
          // Серп идёт туда же, куда рука: слева направо или справа налево.
          this.slashFx(h.x, h.y, angle, reach, tint, 190, rig.swingSide * 1.1);
        }
        if (hits > 0) {
          // Попал: мир на миг замирает и вздрагивает — удар «весит».
          if (crit) {
            this.cameras.main.shake(130, 0.006);
            this.stop(0.05);
            haptic('medium');
          } else {
            this.cameras.main.shake(70, 0.0026);
            this.stop(0.025);
            haptic('light');
          }
        }
      }),
    );
    on.push(
      ev.on('heroHurt', ({ amount, type }) => {
        this.cameras.main.shake(120, clamp(amount / 9000 + 0.003, 0.003, 0.014));
        this.floatText(h.x, h.y - 52, `−${Math.round(amount)}`, type === 'warp' ? '#e07aff' : '#ff5a4a', 23);
        this.blood.explode(5, h.x, h.y);
        const foe = world.nearestEnemy(h.x, h.y, 260);
        this.heroRig.hurt(foe ? Math.atan2(h.y - foe.y, h.x - foe.x) : h.facing + Math.PI, clamp(0.7 + amount / 120, 0.7, 1.6));
        audio.play('hurt');
        haptic(amount > 60 ? 'heavy' : 'medium');
      }),
    );
    on.push(
      ev.on('heal', ({ amount }) => {
        if (amount >= 1) this.floatText(h.x, h.y - 66, `+${Math.round(amount)}`, '#66ff8a', 24);
      }),
    );
    on.push(ev.on('cast', ({ slot }) => this.castFx(slot)));
    on.push(ev.on('fx', (fx) => this.playFx(fx)));
    on.push(
      ev.on('rageEnd', ({ healed }) => {
        if (healed > 0) this.floatText(h.x, h.y - 66, `+${Math.round(healed)}`, '#66ff8a', 28);
        this.waveFx(h.x, h.y, 200, 0x66ff8a, 400);
      }),
    );
    on.push(
      ev.on('levelUp', () => {
        this.waveFx(h.x, h.y, 220, 0xffd66e, 600);
        this.sparks.explode(26, h.x, h.y);
        audio.play('level');
      }),
    );
    on.push(ev.on('pickup', () => audio.play('pickup')));
    on.push(
      ev.on('shot', ({ shot }) => {
        this.addShot(shot);
        audio.play('shot');
      }),
    );
    on.push(ev.on('heroShot', ({ shot }) => this.addHeroShot(shot)));
    on.push(
      ev.on('ally', ({ ally }) => {
        this.addAlly(ally);
        this.waveFx(ally.x, ally.y, 70, 0xbfe0ff, 320);
      }),
    );
    on.push(
      ev.on('allyGone', ({ ally }) => {
        const v = this.allyViews.get(ally.id);
        if (!v) return;
        this.allyViews.delete(ally.id);
        v.shadow.setVisible(false);
        if (v.feet) this.tweens.add({ targets: v.feet, alpha: 0, duration: 200 });
        this.tweens.add({ targets: v.body, alpha: 0, duration: 260, onComplete: () => this.releaseUnit(v) });
      }),
    );
    on.push(
      ev.on('teleStart', ({ tele }) => {
        if (tele.dmg > 0 || tele.half > 10) audio.play('warn');
      }),
    );
    on.push(
      ev.on('teleFire', ({ tele }) => {
        if (tele.dmg <= 0) return;
        this.shapes.push(this.shape('tele', { tele, dur: 0.2 }));
        if (tele.shape === 'circle') {
          this.dust.explode(14, tele.x, tele.y);
          this.cameras.main.shake(120, 0.005);
          audio.play('land');
        } else audio.play('q');
      }),
    );
    on.push(
      ev.on('captainSpawn', () => {
        audio.play('boss');
        this.cameras.main.shake(500, 0.006);
      }),
    );
    on.push(
      ev.on('captainRoar', ({ enemy }) => {
        this.waveFx(enemy.x, enemy.y, 300, 0xff7ad9, 500);
        audio.play('roar');
      }),
    );
    on.push(
      ev.on('captainDead', ({ enemy }) => {
        this.sparks.explode(40, enemy.x, enemy.y);
        this.waveFx(enemy.x, enemy.y, 420, 0xffe9a0, 700);
        this.cameras.main.shake(500, 0.014);
        this.hitStop = 0.18;
      }),
    );
    on.push(ev.on('round', () => audio.play('round')));
    on.push(
      ev.on('gameOver', () => {
        audio.play('death');
        this.blood.explode(40, h.x, h.y);
        this.cameras.main.shake(600, 0.012);
      }),
    );

    for (const e of world.enemies) if (!e.dead) this.addEnemy(e);
    for (const a of world.allies) if (!a.dead) this.addAlly(a);
  }

  /** Короткая остановка кадра на сильном ударе. Не чаще трёх раз в секунду, чтобы бой не «заикался». */
  private stop(sec: number): void {
    if (this.clock - this.lastStop < 0.33) return;
    this.lastStop = this.clock;
    this.hitStop = Math.max(this.hitStop, sec);
  }

  // ───────────────────────── пулы объектов ─────────────────────────

  private take(key: string, depth: number): Phaser.GameObjects.Image {
    const pool = this.pools.get(key);
    const img = pool?.pop() ?? this.add.image(0, 0, key);
    img.setActive(true).setVisible(true).setDepth(depth).setAlpha(1).setRotation(0).setScale(1).setOrigin(0.5);
    img.clearTint();
    img.setTintMode(Phaser.TintModes.MULTIPLY);
    img.setBlendMode(Phaser.BlendModes.NORMAL);
    return img;
  }

  private release(key: string, img: Phaser.GameObjects.Image): void {
    this.tweens.killTweensOf(img);
    img.setActive(false).setVisible(false);
    let pool = this.pools.get(key);
    if (!pool) this.pools.set(key, (pool = []));
    pool.push(img);
  }

  /** Картинка юнита из листа: точка опоры в центре тела, размер по радиусу. */
  private unit(name: string, depth: number, radius: number, vis: number): { body: Phaser.GameObjects.Image; key: string } {
    const u = UNITS[name];
    const key = `u_${name}`;
    const body = this.take(key, depth);
    body.setTexture(key).setOrigin(u.ox, u.oy).setScale((radius * vis) / BODY);
    return { body, key };
  }

  private addEnemy(e: Enemy): void {
    if (this.enemyViews.has(e.id)) return;
    const art = this.enemyArt(e);
    const { body, key } = this.unit(art, e.def.boss ? D.unit + 1 : D.unit, e.r, UNIT_VIS);
    // Вместо тени — красный ободок: врага видно на тёмном камне и в толпе.
    const shadow = this.take('heroRing', D.shadow).setScale((e.r * 1.5) / 40 / SS).setTint(e.def.elite ? 0xff7ad9 : 0xff4a3a).setAlpha(0.6);
    body.setPosition(e.x, e.y).setRotation(e.facing).setAlpha(0);
    shadow.setPosition(e.x, e.y);
    this.dust.explode(e.def.boss ? 18 : 4, e.x, e.y);
    const rig = new Rig(rigOf(art), e.x, e.y, e.facing, e.id);
    const feet = this.makeFeet(rig, e.r * UNIT_VIS, e.def.tint);
    const arms = this.makeArms(rig, D.arm);
    this.enemyViews.set(e.id, { e, body, shadow, key, frame: art, tinted: -1, ring: true, rig, feet, arms, wasWindup: false, atkSeen: e.atkAt, shots: e.shotsLeft });
  }

  /** Пара сапог под корпус. Красятся в цвет доспеха юнита. */
  private makeFeet(rig: Rig, rv: number, tint?: number): Feet | null {
    const p = rig.p;
    if (!p.feet) return null;
    const color = tint ? mulColor(p.footTint, tint) : p.footTint;
    const scale = (p.foot * rv) / 30 / SS;
    const mk = (): Phaser.GameObjects.Image => this.take('foot', D.feet).setTint(color).setScale(scale).setAlpha(0);
    return [mk(), mk()];
  }

  /** Ставит ступни туда, куда их поставил риг. Поднятая нога чуть крупнее и светлее. */
  private placeFeet(feet: Feet, o: RigOut, p: Rig['p'], rv: number, alpha: number): void {
    const base = (p.foot * rv) / 30 / SS;
    for (let i = 0; i < 2; i++) {
      const f = o.feet[i];
      feet[i].setPosition(f.x, f.y).setRotation(f.rot).setScale(base * f.scale).setAlpha(alpha);
    }
  }

  /** Картинки оружия для рук юнита. Лежат под телом: руки выходят из-под наплечников. */
  private makeArms(rig: Rig, depth: number): Arms | null {
    const list = rig.p.arms;
    if (!list) return null;
    const arms: Arms = [];
    for (const arm of list) {
      const art = UNITS[arm.art];
      const key = `u_${arm.art}`;
      if (!art || !this.textures.exists(key)) return this.releaseArms(arms);
      arms.push({ img: this.take(key, depth).setOrigin(art.ox, art.oy).setAlpha(0), key, art, k: arm.scale ?? 1 });
    }
    return arms;
  }

  private releaseArms(arms: Arms | null): null {
    for (const a of arms ?? []) this.release(a.key, a.img);
    return null;
  }

  /** Ставит оружие туда, куда его привёл риг. base — масштаб тела, lift — подъём в прыжке. */
  private placeArms(arms: Arms, o: RigOut, base: number, alpha: number, lift = 0): void {
    for (let i = 0; i < arms.length; i++) {
      const a = arms[i];
      const p = o.arms[i];
      const s = base * a.k;
      a.img.setPosition(p.x, p.y - lift).setRotation(p.rot).setScale(s * p.len, s * p.flip).setAlpha(alpha);
    }
  }

  private paintArms(arms: Arms | null, color: number | null, mode: number = Phaser.TintModes.MULTIPLY): void {
    for (const a of arms ?? []) {
      if (color === null) a.img.clearTint();
      else a.img.setTint(color);
      a.img.setTintMode(mode);
    }
  }

  /** Точка на оружии: t = 1 — кончик, t = 0 — начало лезвия. */
  private armPoint(a: ArmView, p: ArmOut, base: number, t: number): { x: number; y: number } {
    const s = base * a.k;
    const bx = a.art.bx ?? 0;
    const tx = a.art.tx ?? BODY * 2;
    const lx = (bx + (tx - bx) * t) * s * p.len;
    const ly = (a.art.ty ?? 0) * t * s * p.flip;
    const c = Math.cos(p.rot);
    const sn = Math.sin(p.rot);
    return { x: p.x + lx * c - ly * sn, y: p.y + lx * sn + ly * c };
  }

  /** Короткий яркий росчерк в месте попадания. */
  private hitSpark(x: number, y: number, angle: number, scale: number, tint: number): void {
    const img = this.take('flash', D.fx).setBlendMode(Phaser.BlendModes.ADD).setTint(tint);
    const s = (scale * 1.25) / SS;
    img.setOrigin(0.5, 0.5).setPosition(x, y).setRotation(angle).setScale(s * 0.6, s);
    this.tweens.add({ targets: img, alpha: 0, scaleX: s * 1.9, scaleY: s * 0.45, duration: 120, ease: 'Quad.easeOut', onComplete: () => this.release('flash', img) });
    this.sparks.explode(scale > 1 ? 7 : 3, x, y);
  }

  /** Как замахивается враг: по тому, что он задумал. Нет ответа — как записано в его повадках. */
  private enemyMode(e: Enemy): AttackMode | undefined {
    if (e.kind === 'bomber') return 'swell';
    if (e.kind === 'berserker') return 'thrust';
    if (e.kind === 'kakophoni' || e.kind === 'apostle') return 'cast';
    switch (e.pending) {
      case 'dash':
      case 'slam':
        return 'thrust';
      case 'scream':
      case 'nova':
        return 'cast';
      case 'guard':
        return 'none';
      case 'swing':
      case 'whip':
      case 'dance':
      case 'dance2':
        return 'sweep';
      default:
        return undefined;
    }
  }

  /** Дульная вспышка: короткий язык пламени из ствола или посоха. */
  private muzzle(x: number, y: number, angle: number, scale: number, tint: number): void {
    const img = this.take('flash', D.fx).setBlendMode(Phaser.BlendModes.ADD).setTint(tint);
    const s = (scale * (0.85 + Math.random() * 0.3)) / SS;
    img.setOrigin(10 / 72, 0.5).setPosition(x, y).setRotation(angle).setScale(s, Math.random() < 0.5 ? s : -s);
    this.tweens.add({ targets: img, alpha: 0, scaleX: s * 1.35, duration: 80, ease: 'Quad.easeOut', onComplete: () => this.release('flash', img) });
  }

  /** Где сейчас кончик оружия у картинки: для следа клинка и вспышки выстрела. */
  private tipOf(body: Phaser.GameObjects.Image, frame: string, k = 1): { x: number; y: number } {
    const u = UNITS[frame];
    const tx = (u?.tx ?? BODY * 2) * body.scaleX * k;
    const ty = (u?.ty ?? 0) * body.scaleY * k;
    const c = Math.cos(body.rotation);
    const s = Math.sin(body.rotation);
    return { x: body.x + tx * c - ty * s, y: body.y + tx * s + ty * c };
  }

  /**
   * Кормит след клинка. Между кадрами оружие проходит большую дугу, поэтому положения
   * между прошлым и нынешним кадром досчитываются — след выходит гладкой дугой, а не ломаной.
   */
  private feedTrail(tr: Trail, on: boolean, body: Phaser.GameObjects.Image, frame: string): void {
    const rot = body.rotation;
    if (on && tr.color) {
      const u = UNITS[frame];
      const tx = (u?.tx ?? BODY * 2) * body.scaleX;
      const ty = (u?.ty ?? 0) * body.scaleY;
      let d = rot - tr.lrot;
      if (!tr.live) d = 0;
      const n = tr.live ? clamp(Math.ceil(Math.abs(d) / 0.14), 1, 14) : 1;
      for (let i = 1; i <= n; i++) {
        const k = i / n;
        const a = tr.live ? tr.lrot + d * k : rot;
        const x = tr.live ? tr.lx + (body.x - tr.lx) * k : body.x;
        const y = tr.live ? tr.ly + (body.y - tr.ly) * k : body.y;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const px = tx * c - ty * s;
        const py = tx * s + ty * c;
        tr.pts.push({ x0: x + px * 0.42, y0: y + py * 0.42, x1: x + px, y1: y + py, t: 0 });
      }
      if (tr.pts.length > 60) tr.pts.splice(0, tr.pts.length - 60);
    }
    tr.live = on;
    tr.lx = body.x;
    tr.ly = body.y;
    tr.lrot = rot;
  }

  /** След за лезвием оружия отдельным слоем: лента от начала лезвия до кончика, дуга досчитывается между кадрами. */
  private feedArmTrail(tr: Trail, idx: number, a: ArmView | undefined, p: ArmOut | undefined, base: number): void {
    const on = idx >= 0 && !!a && !!p && tr.color !== 0;
    if (on && a && p) {
      const s = base * a.k;
      const bx = (a.art.bx ?? 0) * s;
      const tx = (a.art.tx ?? BODY * 2) * s * p.len;
      const ty = (a.art.ty ?? 0) * s * p.flip;
      const cont = tr.live && tr.arm === idx;
      let d = p.rot - tr.lrot;
      if (!cont) d = 0;
      const n = cont ? clamp(Math.ceil(Math.abs(d) / 0.12), 1, 20) : 1;
      for (let i = 1; i <= n; i++) {
        const k = i / n;
        const rot = cont ? tr.lrot + d * k : p.rot;
        const x = cont ? tr.lx + (p.x - tr.lx) * k : p.x;
        const y = cont ? tr.ly + (p.y - tr.ly) * k : p.y;
        const c = Math.cos(rot);
        const sn = Math.sin(rot);
        tr.pts.push({ x0: x + bx * c, y0: y + bx * sn, x1: x + tx * c - ty * sn, y1: y + tx * sn + ty * c, t: 0 });
      }
      if (tr.pts.length > 80) tr.pts.splice(0, tr.pts.length - 80);
      tr.lx = p.x;
      tr.ly = p.y;
      tr.lrot = p.rot;
    }
    tr.live = on;
    tr.arm = idx;
  }

  private drawTrail(g: Phaser.GameObjects.Graphics, tr: Trail, dt: number): void {
    const pts = tr.pts;
    let dead = 0;
    for (const p of pts) {
      p.t += dt;
      if (p.t >= TRAIL_LIFE) dead++;
    }
    if (dead > 0) pts.splice(0, dead);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const k = 1 - b.t / TRAIL_LIFE;
      // Яркая кромка у кончика и бледное полотно клинка за ней.
      // Полотно клинка бледное у рукояти и плотное у кончика, по кромке — яркая линия.
      const amx = (a.x0 + a.x1) * 0.5;
      const amy = (a.y0 + a.y1) * 0.5;
      const bmx = (b.x0 + b.x1) * 0.5;
      const bmy = (b.y0 + b.y1) * 0.5;
      g.fillStyle(tr.color, 0.14 * k * k);
      g.fillTriangle(a.x0, a.y0, amx, amy, bmx, bmy);
      g.fillTriangle(a.x0, a.y0, bmx, bmy, b.x0, b.y0);
      g.fillStyle(tr.color, 0.42 * k * k);
      g.fillTriangle(amx, amy, a.x1, a.y1, b.x1, b.y1);
      g.fillTriangle(amx, amy, b.x1, b.y1, bmx, bmy);
      g.lineStyle(3, 0xffffff, 0.8 * k);
      g.lineBetween(a.x1, a.y1, b.x1, b.y1);
    }
  }

  /** Чья картинка у врага: своя, чужая с оттенком или картинка героя (двойники Альфа-Легиона). */
  private enemyArt(e: Enemy): string {
    const art = e.def.art;
    if (art === 'hero') return this.world.hero.def.id;
    return art ?? e.kind;
  }

  private addAlly(a: Ally): void {
    if (this.allyViews.has(a.id)) return;
    const alt = ALLY_ART[a.kind];
    const { body, key } = this.unit(alt?.art ?? a.kind, D.unit, a.r, UNIT_VIS);
    if (alt?.tint) body.setTint(alt.tint);
    const shadow = this.take('shadow', D.shadow).setScale((a.r * 2.8) / 64 / SS);
    body.setPosition(a.x, a.y).setRotation(a.facing);
    shadow.setPosition(a.x + 4, a.y + 6);
    const art = alt?.art ?? a.kind;
    const rig = new Rig(rigOf(art), a.x, a.y, a.facing, a.id);
    const feet = this.makeFeet(rig, a.r * UNIT_VIS, alt?.tint);
    const arms = this.makeArms(rig, D.arm);
    if (alt?.tint) this.paintArms(arms, alt.tint);
    this.allyViews.set(a.id, { a, body, shadow, key, frame: art, tinted: 0, rig, feet, arms, wasWindup: false, atkSeen: a.attackAt, shots: 0 });
  }

  /** Стойка или удар: у кого есть вторая картинка, тот вытягивает руку только в момент атаки. */
  private setFrame(v: UnitView, name: string): void {
    if (v.frame === name) return;
    const u = UNITS[name];
    if (!u) return;
    v.frame = name;
    v.body.setTexture(`u_${name}`).setOrigin(u.ox, u.oy);
  }

  private setHeroFrame(strike: boolean): void {
    const id = this.world.hero.def.id;
    const name = strike && UNITS[`${id}_atk`] ? `${id}_atk` : id;
    if (name === this.heroFrame) return;
    const u = UNITS[name];
    if (this.heroFrame && this.heroBody.visible && !this.bridge.paused()) {
      // Смена позы на лету: прошлая поза остаётся тающим отпечатком — рука «смазывается», а не перескакивает.
      const old = UNITS[this.heroFrame];
      const key = this.heroKey;
      const b = this.heroBody;
      const ghost = this.take(key, D.hero - 1).setOrigin(old.ox, old.oy).setPosition(b.x, b.y).setRotation(b.rotation).setScale(b.scaleX, b.scaleY).setAlpha(0.55);
      this.tweens.add({ targets: ghost, alpha: 0, duration: 90, onComplete: () => this.release(key, ghost) });
    }
    this.heroFrame = name;
    this.heroKey = `u_${name}`;
    this.heroBody.setTexture(this.heroKey).setOrigin(u.ox, u.oy);
  }

  private releaseUnit(v: UnitView): void {
    if (v.feet) {
      for (const f of v.feet) this.release('foot', f);
      v.feet = null;
    }
    v.arms = this.releaseArms(v.arms);
    this.release(v.key, v.body);
    this.release(v.ring ? 'heroRing' : 'shadow', v.shadow);
  }

  private addShot(s: Shot): void {
    const img = this.take('bolt', D.shot).setBlendMode(Phaser.BlendModes.ADD);
    img.setPosition(s.x, s.y).setRotation(Math.atan2(s.vy, s.vx)).setScale(1.2 / SS);
    this.shotViews.set(s.id, img);
  }

  private addHeroShot(s: HeroShot): void {
    const angle = Math.atan2(s.vy, s.vx);
    if (s.type === 'warp') {
      // Варп-снаряд — своя картинка: сгусток пси-огня с хвостом.
      const img = this.take('u_psybolt', D.shot).setBlendMode(Phaser.BlendModes.ADD);
      img.setPosition(s.x, s.y).setRotation(angle).setScale((s.src === 'attack' ? 62 : 46) / 112);
      this.heroShotViews.set(s.id, { img, key: 'u_psybolt' });
      return;
    }
    const img = this.take('streak', D.shot).setBlendMode(Phaser.BlendModes.ADD).setTint(TYPE_TINT[s.type]);
    const size = s.src === 'attack' ? 1.7 : 1.1;
    img.setPosition(s.x, s.y).setRotation(angle).setScale(size / SS, (size * 1.3) / SS);
    this.heroShotViews.set(s.id, { img, key: 'streak' });
  }

  /** Картинка, которая летит из точки в точку и исчезает (граната, копьё). */
  private fly(key: string, x: number, y: number, x2: number, y2: number, px: number, ms: number, arc: number, spin: number, done: () => void): void {
    const u = UNITS[key.slice(2)];
    const img = this.take(key, D.shot).setScale(px / (u?.h ?? 64)).setPosition(x, y);
    const angle = Math.atan2(y2 - y, x2 - x);
    img.setRotation(angle);
    const state = { k: 0 };
    this.tweens.add({
      targets: state,
      k: 1,
      duration: ms,
      onUpdate: () => {
        const k = state.k;
        img.setPosition(x + (x2 - x) * k, y + (y2 - y) * k - Math.sin(k * Math.PI) * arc);
        if (spin) img.setRotation(angle + k * spin);
      },
      onComplete: () => {
        this.release(key, img);
        done();
      },
    });
  }

  /** Языки пламени, которые вспыхивают и гаснут (поджог, огненная полоса). */
  private flame(x: number, y: number, px: number, ms: number, delay = 0): void {
    const img = this.take('u_flame', D.zone + 1).setBlendMode(Phaser.BlendModes.ADD);
    const s = px / 160;
    img.setPosition(x, y).setScale(s * 0.4).setAlpha(0).setRotation((Math.random() - 0.5) * 0.6);
    this.tweens.add({ targets: img, alpha: 0.95, scale: s, delay, duration: ms * 0.3, ease: 'Quad.easeOut' });
    this.tweens.add({ targets: img, alpha: 0, scaleY: s * 1.3, delay: delay + ms * 0.3, duration: ms * 0.7, onComplete: () => this.release('u_flame', img) });
  }

  private addOrb(o: Orb): { img: Phaser.GameObjects.Image; key: string } {
    let view: { img: Phaser.GameObjects.Image; key: string };
    if (o.heal > 0) {
      const img = this.take('u_orb', D.orb).setScale(15 / BODY);
      view = { img, key: 'u_orb' };
    } else {
      const img = this.take('glow', D.orb).setBlendMode(Phaser.BlendModes.ADD).setTint(0xffc64a);
      img.setScale(clamp(0.2 + o.xp / 60, 0.24, 0.7) / SS);
      view = { img, key: 'glow' };
    }
    this.orbViews.set(o.id, view);
    return view;
  }

  private addDecal(x: number, y: number, r: number): void {
    const key = `blood${this.decalNext % 3}`;
    let img = this.decals[this.decalNext % 90];
    if (!img) {
      img = this.add.image(x, y, key).setDepth(D.decal);
      this.decals[this.decalNext % 90] = img;
    } else img.setTexture(key);
    this.decalNext++;
    img
      .setPosition(x, y)
      .setVisible(true)
      .setRotation(this.decalNext * 1.7)
      .setScale(((r / 22) * (0.8 + (this.decalNext % 5) * 0.12)) / SS)
      .setAlpha(0.7);
  }

  // ───────────────────────── эффекты ─────────────────────────

  private floatText(x: number, y: number, str: string, color: string, size: number): void {
    const text =
      this.textPool.pop() ??
      this.add
        .text(0, 0, '', {
          fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
          fontStyle: '800',
          fontSize: '24px',
          color: '#ffffff',
          stroke: '#140606',
          strokeThickness: 5,
          resolution: 2,
        })
        .setOrigin(0.5)
        .setDepth(D.text);
    text.setText(str).setColor(color).setFontSize(size).setPosition(x + (Math.random() - 0.5) * 18, y).setAlpha(1).setScale(1.25).setVisible(true);
    this.floats.push({ text, t: 0, dur: 0.65, vx: (Math.random() - 0.5) * 50, vy: -95 });
  }

  private slashFx(x: number, y: number, angle: number, scale: number, tint: number, ms: number, sweep = 0): void {
    const img = this.take('slash', D.fx).setBlendMode(Phaser.BlendModes.ADD).setTint(tint);
    img.setOrigin(20 / 160, 0.5).setPosition(x, y).setRotation(angle - sweep * 0.5).setScale((scale * 0.86) / SS);
    this.tweens.add({
      targets: img,
      alpha: 0,
      scale: scale / SS,
      rotation: angle + sweep * 0.5,
      duration: ms,
      ease: 'Cubic.easeOut',
      onComplete: () => this.release('slash', img),
    });
  }

  private waveFx(x: number, y: number, radius: number, tint: number, ms: number): void {
    const img = this.take('wave', D.fx).setBlendMode(Phaser.BlendModes.ADD).setTint(tint);
    const full = (radius * 2) / 252 / SS;
    img.setPosition(x, y).setScale(full * 0.25).setAlpha(0.95);
    this.tweens.add({
      targets: img,
      alpha: 0,
      scale: full,
      duration: ms,
      ease: 'Cubic.easeOut',
      onComplete: () => this.release('wave', img),
    });
  }

  private shape(kind: Shape['kind'], p: Partial<Shape>): Shape {
    return { kind, x: 0, y: 0, x2: 0, y2: 0, r: 0, angle: 0, half: 0, color: 0xffffff, w: 3, t: 0, dur: 0.2, pts: null, tele: null, ...p };
  }

  private beam(x: number, y: number, x2: number, y2: number, color: number, w: number, dur: number, jag = 0): void {
    let pts: number[] | null = null;
    if (jag > 0) {
      // Молния: ломаная со случайными изломами.
      const len = Math.hypot(x2 - x, y2 - y) || 1;
      const n = Math.max(2, Math.round(len / 46));
      const nx = -(y2 - y) / len;
      const ny = (x2 - x) / len;
      pts = [x, y];
      for (let i = 1; i < n; i++) {
        const k = i / n;
        const off = (Math.random() - 0.5) * 2 * jag;
        pts.push(x + (x2 - x) * k + nx * off, y + (y2 - y) * k + ny * off);
      }
      pts.push(x2, y2);
    }
    this.shapes.push(this.shape('beam', { x, y, x2, y2, color, w, dur, pts }));
  }

  /** Вспышка при нажатии способности, у которой нет своего эффекта в правилах. */
  private castFx(slot: AbilitySlot): void {
    const h = this.world.hero;
    const audio = this.bridge.audio;
    const id = h.def.id;
    // Способность — тоже движение тела: направленный удар идёт взмахом или уколом, заклинание — жестом.
    const ab = h.def.abilities[slot];
    const rig = this.heroRig;
    if (ab.aim === 'dir' && !h.def.shotSpeed) rig.strike(h.facing, ab.cone ? 'sweep' : 'thrust');
    else if (ab.aim) rig.strike(h.facing, 'cast');
    rig.pop(ab.aim ? 0.6 : 1);
    haptic('light');
    if (id === 'kharn' && slot === 'r') {
      this.waveFx(h.x, h.y, 260, 0xff2010, 500);
      this.cameras.main.flash(260, 150, 10, 5);
      audio.play('rage');
      haptic('heavy');
    } else if (id === 'loken' && slot === 'e') {
      this.waveFx(h.x, h.y, 130, 0xbfd8ff, 360);
      audio.play('block');
    } else if (id === 'tarvitz' && slot === 'w') {
      audio.play('swing');
    } else if (id === 'tarvitz' && slot === 'r') {
      this.cameras.main.flash(200, 110, 60, 150);
      audio.play('rage');
      haptic('heavy');
    }
  }

  /** Эффекты способностей, предметов и пассивок. */
  private playFx(fx: Fx): void {
    const audio = this.bridge.audio;
    const cam = this.cameras.main;
    const r = fx.r ?? 100;
    const x2 = fx.x2 ?? fx.x;
    const y2 = fx.y2 ?? fx.y;
    switch (fx.kind) {
      case 'spin': {
        const s = (r + 10) / 134;
        const a = this.world.hero.facing;
        this.slashFx(fx.x, fx.y, a, s, 0xff3a2a, 280, Math.PI * 1.6);
        this.slashFx(fx.x, fx.y, a + Math.PI, s, 0xff3a2a, 280, Math.PI * 1.6);
        this.waveFx(fx.x, fx.y, r, 0xff4030, 240);
        this.spinLeft = 0.3;
        cam.shake(140, 0.007);
        this.stop(0.05);
        audio.play('q');
        haptic('heavy');
        break;
      }
      case 'land':
        this.waveFx(fx.x, fx.y, r, 0xffffff, 300);
        this.dust.explode(22, fx.x, fx.y);
        this.sparks.explode(10, fx.x, fx.y);
        cam.shake(200, 0.011);
        this.stop(0.06);
        audio.play('land');
        haptic('heavy');
        break;
      case 'roar':
        for (let i = 0; i < 3; i++) this.time.delayedCall(i * 90, () => this.waveFx(fx.x, fx.y, r, 0xffe9a0, 420));
        cam.shake(380, 0.006);
        audio.play('roar');
        haptic('heavy');
        break;
      case 'howl':
        for (let i = 0; i < 2; i++) this.time.delayedCall(i * 110, () => this.waveFx(fx.x, fx.y, r, 0xbfd8ff, 420));
        cam.shake(240, 0.004);
        audio.play('roar');
        break;
      case 'dash':
        this.beam(fx.x, fx.y, x2, y2, 0xffffff, 10, 0.22);
        this.dust.explode(8, fx.x, fx.y);
        audio.play('leap');
        break;
      case 'counter':
        this.slashFx(fx.x, fx.y, Math.atan2(y2 - fx.y, x2 - fx.x), 1.2, 0xffd23a, 200);
        this.sparks.explode(8, x2, y2);
        audio.play('crit');
        break;
      case 'parry':
        this.sparks.explode(16, fx.x, fx.y);
        this.waveFx(fx.x, fx.y, 90, 0xffffff, 200);
        this.floatText(fx.x, fx.y - 60, 'ПАРИРОВАЛ', '#ffffff', 20);
        this.stop(0.06);
        audio.play('block');
        haptic('medium');
        break;
      case 'block':
        this.sparks.explode(6, fx.x, fx.y);
        this.floatText(fx.x, fx.y - 56, 'БЛОК', '#cfd6e6', 18);
        audio.play('block');
        break;
      case 'banner':
        this.waveFx(fx.x, fx.y, r, 0xffd66e, 500);
        this.dust.explode(10, fx.x, fx.y);
        audio.play('round');
        break;
      case 'blink':
        this.beam(fx.x, fx.y, x2, y2, 0xe0b8ff, 6, 0.18);
        this.slashFx(x2, y2, Math.atan2(y2 - fx.y, x2 - fx.x), 0.9, 0xffe9ff, 160);
        this.sparks.explode(5, x2, y2);
        audio.play('swing');
        break;
      case 'lane': {
        const a = fx.angle ?? 0;
        const ex = fx.x + Math.cos(a) * r;
        const ey = fx.y + Math.sin(a) * r;
        this.beam(fx.x, fx.y, ex, ey, 0xff6a10, 92, 0.45);
        this.beam(fx.x, fx.y, ex, ey, 0xffe090, 30, 0.3);
        for (let i = 1; i <= 12; i++) {
          const k = i / 12;
          this.embers.explode(3, fx.x + (ex - fx.x) * k, fx.y + (ey - fx.y) * k);
          if (i % 2 === 0) this.flame(fx.x + (ex - fx.x) * k, fx.y + (ey - fx.y) * k, 90, 520, i * 18);
        }
        cam.shake(120, 0.004);
        audio.play('fire');
        break;
      }
      case 'cone':
        this.shapes.push(this.shape('cone', { x: fx.x, y: fx.y, r, angle: fx.angle ?? 0, half: 0.7, color: 0x9a7aff, dur: 0.3 }));
        cam.shake(140, 0.005);
        audio.play('q');
        break;
      case 'gaze':
        this.waveFx(fx.x, fx.y, r, 0x7ae0ff, 520);
        this.waveFx(fx.x, fx.y, r * 0.6, 0xc79bff, 420);
        audio.play('zap');
        break;
      case 'rubric':
        this.waveFx(fx.x, fx.y, r, 0xfff2b0, 520);
        this.waveFx(fx.x, fx.y, r, 0x7ab8ff, 700);
        cam.flash(240, 120, 150, 255);
        cam.shake(300, 0.01);
        audio.play('rage');
        haptic('heavy');
        break;
      case 'bolt':
        this.beam(fx.x, fx.y, x2, y2, 0xb8c8ff, 4, 0.16, 16);
        audio.play('zap');
        break;
      case 'nova':
        this.waveFx(fx.x, fx.y, r, 0xffb040, 220);
        this.sparks.explode(4, fx.x, fx.y);
        break;
      case 'grenade':
        this.fly('u_grenade', x2, y2, fx.x, fx.y, 26, 220, 70, Math.PI * 3, () => {
          this.waveFx(fx.x, fx.y, r, 0xffa030, 300);
          this.flame(fx.x, fx.y, r * 0.9, 380);
          this.dust.explode(12, fx.x, fx.y);
          this.sparks.explode(10, fx.x, fx.y);
          cam.shake(120, 0.004);
          audio.play('land');
        });
        break;
      case 'laser':
        this.beam(fx.x, fx.y, x2, y2, 0xff3020, 2.5, 0.12);
        break;
      case 'ignite':
        this.waveFx(fx.x, fx.y, r, 0xff7a1a, 260);
        this.flame(fx.x, fx.y, Math.min(r, 120), 420);
        this.embers.explode(8, fx.x, fx.y);
        break;
      case 'guard':
        this.waveFx(fx.x, fx.y, r, 0xfff2c0, 360);
        this.floatText(fx.x, fx.y - 60, 'Стойка!', '#fff2c0', 22);
        audio.play('block');
        break;
      case 'summon':
        this.waveFx(fx.x, fx.y, r + 30, 0xbfe0ff, 420);
        this.sparks.explode(10, fx.x, fx.y);
        audio.play('zap');
        break;
      case 'crescent': {
        // «Серп Хемоса»: широкий белый взмах, след клинка и вспышка конуса.
        const a = fx.angle ?? this.world.hero.facing;
        const s = r / 134;
        this.slashFx(fx.x, fx.y, a, s, 0xe8d8ff, 300, 2.1);
        this.time.delayedCall(40, () => this.slashFx(fx.x, fx.y, a, s * 0.8, 0xffffff, 240, 1.8));
        this.shapes.push(this.shape('cone', { x: fx.x, y: fx.y, r, angle: a, half: 1.05, color: 0xc8a8ff, dur: 0.22 }));
        this.sparks.explode(10, fx.x + Math.cos(a) * r * 0.6, fx.y + Math.sin(a) * r * 0.6);
        this.spinLeft = 0;
        this.sinceAttack = 0;
        cam.shake(130, 0.006);
        this.stop(0.05);
        audio.play('q');
        haptic('medium');
        break;
      }
      case 'cleave':
        this.slashFx(fx.x, fx.y, (fx.angle ?? this.world.hero.facing) + Math.PI, r / 134, 0xff8a60, 200, Math.PI * 1.2);
        break;
      case 'bash':
        // Громовой молот: молния бьёт сверху в цель.
        this.beam(fx.x + 30, fx.y - 220, fx.x, fx.y, 0x9ad0ff, 5, 0.2, 20);
        this.waveFx(fx.x, fx.y, 90, 0x9ad0ff, 260);
        this.sparks.explode(12, fx.x, fx.y);
        this.stop(0.04);
        audio.play('zap');
        break;
      case 'twin': {
        const a = fx.angle ?? this.world.hero.facing;
        this.slashFx(fx.x, fx.y, a - 0.35, 0.9, 0xc0e0ff, 170);
        this.time.delayedCall(70, () => this.slashFx(fx.x, fx.y, a + 0.35, 0.9, 0xc0e0ff, 170));
        break;
      }
      case 'jump':
        this.waveFx(fx.x, fx.y, r, 0xffd0a0, 320);
        this.dust.explode(20, fx.x, fx.y);
        this.embers.explode(8, fx.x, fx.y);
        cam.shake(180, 0.009);
        this.stop(0.05);
        audio.play('land');
        haptic('heavy');
        break;
      case 'spear':
        // Копьё Тзинча: пси-снаряд летит к цели и взрывается.
        this.fly('u_psybolt', fx.x, fx.y - 30, x2, y2, 40, 160, 0, 0, () => {
          this.waveFx(x2, y2, 110, 0x7ae0ff, 320);
          this.sparks.explode(8, x2, y2);
        });
        this.beam(fx.x, fx.y - 30, x2, y2, 0x7ae0ff, 3, 0.2);
        audio.play('zap');
        break;
      case 'halo':
        this.waveFx(fx.x, fx.y, r, 0xffe070, 420);
        this.waveFx(fx.x, fx.y, r * 0.6, 0xffffff, 320);
        this.floatText(fx.x, fx.y - 70, 'ОРЕОЛ', '#ffe070', 22);
        audio.play('block');
        haptic('medium');
        break;
      case 'refresh':
        this.waveFx(fx.x, fx.y, 160, 0x7ae0ff, 420);
        this.sparks.explode(14, fx.x, fx.y);
        this.floatText(fx.x, fx.y - 70, 'ПЕРЕЗАРЯДКА', '#7ae0ff', 20);
        audio.play('level');
        break;
      case 'rift':
        this.waveFx(fx.x, fx.y, r, 0xb44aff, 400);
        this.sparks.explode(8, fx.x, fx.y);
        audio.play('zap');
        break;
      case 'whirl': {
        const a = this.world.hero.facing;
        const s = (r + 10) / 134;
        this.slashFx(fx.x, fx.y, a, s, 0xffd0a0, 240, Math.PI * 1.6);
        this.slashFx(fx.x, fx.y, a + Math.PI, s, 0xffd0a0, 240, Math.PI * 1.6);
        this.spinLeft = 0.3;
        audio.play('swing');
        break;
      }
      case 'burst':
        this.waveFx(fx.x, fx.y, r, 0xffa030, 200);
        this.sparks.explode(3, fx.x, fx.y);
        break;
      case 'fist':
        // «Удар кулака»: красный конус и тяжёлый толчок.
        this.shapes.push(this.shape('cone', { x: fx.x, y: fx.y, r, angle: fx.angle ?? 0, half: 0.8, color: 0xff5030, dur: 0.28 }));
        this.dust.explode(14, fx.x + Math.cos(fx.angle ?? 0) * 60, fx.y + Math.sin(fx.angle ?? 0) * 60);
        cam.shake(180, 0.01);
        this.stop(0.06);
        audio.play('land');
        haptic('heavy');
        break;
      case 'boom':
        this.waveFx(fx.x, fx.y, r, 0xffa030, 280);
        this.flame(fx.x, fx.y, Math.min(r, 130) * 0.9, 340);
        this.sparks.explode(8, fx.x, fx.y);
        this.dust.explode(8, fx.x, fx.y);
        cam.shake(110, 0.004);
        audio.play('land');
        break;
      case 'pulse':
        for (let i = 0; i < 2; i++) this.time.delayedCall(i * 100, () => this.waveFx(fx.x, fx.y, r, 0x6ad8ff, 420));
        this.sparks.explode(10, fx.x, fx.y);
        audio.play('zap');
        break;
      case 'split':
        this.waveFx(fx.x, fx.y, r, 0xff6ad0, 260);
        this.sparks.explode(4, fx.x, fx.y);
        break;
      case 'mine':
        this.fly('u_grenade', x2, y2, fx.x, fx.y, 22, 260, 60, Math.PI * 2, () => this.dust.explode(4, fx.x, fx.y));
        break;
      case 'revive':
        this.waveFx(fx.x, fx.y, r, 0xfff2c0, 520);
        this.waveFx(fx.x, fx.y, r * 0.6, 0x7ad0ff, 420);
        cam.flash(260, 255, 240, 200);
        cam.shake(260, 0.008);
        audio.play('level');
        haptic('heavy');
        break;
      case 'free':
        this.waveFx(fx.x, fx.y, r, 0xffd66e, 420);
        this.sparks.explode(12, fx.x, fx.y);
        audio.play('level');
        break;
    }
  }

  // ───────────────────────── кадр ─────────────────────────

  update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs, 100) / 1000;
    const world = this.world;
    this.numbersThisFrame = 0;
    this.sparksThisFrame = 0;

    if (!this.bridge.paused()) {
      this.clock += dt;
      if (this.hitStop > 0) {
        this.hitStop -= dt;
      } else {
        this.acc += dt;
        let steps = 0;
        const input = this.bridge.input();
        while (this.acc >= STEP && steps < 4) {
          world.step(STEP, input);
          this.acc -= STEP;
          steps++;
        }
        if (steps === 4) this.acc = 0;
      }
      this.sinceAttack += dt;
      this.spinLeft = Math.max(0, this.spinLeft - dt);
      this.stepFloats(dt);
      this.stepShapes(dt);
    }

    // На стоп-кадре сильного удара замирает и анимация — иначе удар не «весит».
    const adt = this.bridge.paused() || this.hitStop > 0 ? 0 : dt;
    this.syncHero(dt);
    this.syncEnemies(adt);
    this.syncAllies(adt);
    this.syncGear();
    this.syncShotsAndOrbs();
    this.drawGround();
    this.drawAim();
    this.followCamera(dt);
    this.bridge.onFrame();
  }

  private stepFloats(dt: number): void {
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.t += dt;
      const k = f.t / f.dur;
      if (k >= 1) {
        f.text.setVisible(false);
        this.textPool.push(f.text);
        this.floats.splice(i, 1);
        continue;
      }
      f.text.x += f.vx * dt;
      f.text.y += f.vy * dt * (1 - k);
      f.text.setScale(k < 0.15 ? 1.25 - (k / 0.15) * 0.25 : 1);
      f.text.setAlpha(k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1);
    }
  }

  private stepShapes(dt: number): void {
    for (let i = this.shapes.length - 1; i >= 0; i--) {
      const s = this.shapes[i];
      s.t += dt;
      if (s.t >= s.dur) this.shapes.splice(i, 1);
    }
  }

  private syncHero(dt: number): void {
    const world = this.world;
    const h = world.hero;
    const base = (h.r * HERO_VIS) / BODY;
    let lift = 0;
    let grow = 1;
    if (h.leap && (h.leap.kind === 'leap' || h.leap.kind === 'jump')) {
      const k = clamp(h.leap.t / h.leap.dur, 0, 1);
      const arc = Math.sin(k * Math.PI);
      lift = arc * 70;
      grow = 1 + arc * 0.3;
    }

    // Корпус смотрит туда, куда бьёт. Сам удар (замах, пронос, возврат), походку и отдачу считает риг.
    const rig = this.heroRig;
    const paused = this.bridge.paused();
    const adt = paused || this.hitStop > 0 ? 0 : dt;
    const rv = h.r * HERO_VIS;
    const air = !!h.leap && (h.leap.kind === 'leap' || h.leap.kind === 'jump');
    const dash = !!h.leap && h.leap.kind === 'dash';
    const target = h.swing >= 0 || this.sinceAttack < 0.3 ? h.swingAngle : h.facing;
    if (this.wasAir && !air && !h.dead) {
      // Приземление: присел под весом доспеха, из-под ног пыль.
      rig.land();
      this.dust.explode(8, h.x, h.y);
    }
    this.wasAir = air;
    // Замах сорвался (герой пошёл, прыгнул, цель пропала) — рука спокойно опускается.
    if (rig.winding && h.swing < 0 && this.sinceAttack > 0.05) rig.relax();
    // Погиб: тело валится набок, темнеет и остаётся лежать.
    let fall = 0;
    if (h.dead) {
      this.deadT += paused ? 0 : dt;
      fall = 1 - (1 - clamp(this.deadT / 0.45, 0, 1)) ** 3;
    } else this.deadT = 0;
    const spin = this.spinLeft > 0 ? (1 - this.spinLeft / 0.3) * Math.PI * 2 : 0;
    const o = rig.update(h.dead ? 0 : adt, h.x, h.y, target, rv, { air, dash, snap: !!h.leap, turn: 22, spin: spin + fall * 1.25 });
    this.setHeroFrame(o.strike || this.spinLeft > 0);
    const rot = o.rot;
    if (o.step && !air) {
      const f = o.feet[o.step - 1];
      if (rig.p.feet) this.dust.explode(1, f.x, f.y);
      else this.dust.explode(1, h.x, h.y);
    }

    const hx = o.x;
    const hy = o.y - lift;
    this.heroShadow.setPosition(h.x + 4, h.y + 7).setScale((h.r * 2.9 * (1 - (grow - 1) * 0.8)) / 64 / SS).setAlpha(h.dead ? 0 : 1);
    this.heroRing.setPosition(h.x, h.y).setAlpha(h.dead || h.leap ? 0 : 0.85);
    this.heroBody
      .setPosition(hx, hy)
      .setRotation(rot)
      .setScale(base * grow * o.sx * (1 - fall * 0.14), base * grow * o.sy * (1 - fall * 0.14))
      .setVisible(true);
    if (rig.p.feet) {
      this.placeFeet(this.heroFeet, o, rig.p, rv, h.dead ? 1 - fall : air ? 0.6 : 1);
      if (air) for (const f of this.heroFeet) f.setPosition(f.x, f.y - lift * 0.8);
    }

    // След клинка: пока идёт удар или герой крутится.
    const arms = this.heroArms;
    this.trailGfx.clear();
    const cutting = !h.dead && !paused;
    if (arms) {
      let li = cutting ? o.arms.findIndex((a) => a.live) : -1;
      if (li < 0 && cutting && this.spinLeft > 0) li = 0;
      this.feedArmTrail(this.heroTrail, li, arms[li], o.arms[li], base * grow);
    } else this.feedTrail(this.heroTrail, cutting && (o.slashing || this.spinLeft > 0), this.heroBody, this.heroFrame);
    this.drawTrail(this.trailGfx, this.heroTrail, adt);

    const hurt = world.time - h.hurtAt < 0.09;
    let paint: number | null = null;
    let paintMode: number = Phaser.TintModes.MULTIPLY;
    if (h.dead) paint = 0x6a4a44;
    else if (hurt) {
      paint = 0xff5a4a;
      paintMode = Phaser.TintModes.FILL;
    } else if (world.raging) paint = 0xff9a8a;
    if (paint === null) this.heroBody.clearTint();
    else this.heroBody.setTint(paint);
    this.heroBody.setTintMode(paintMode);
    const seen = world.time < h.invulnUntil ? 0.55 + Math.sin(this.clock * 40) * 0.25 : 1;
    this.heroBody.setAlpha(seen);
    if (arms) {
      this.placeArms(arms, o, base * grow * (1 - fall * 0.14), seen, lift);
      this.paintArms(arms, paint, paintMode);
    }

    // След рывка: тающие копии героя.
    if (h.leap && h.leap.kind === 'dash' && !this.bridge.paused()) {
      this.trailT -= dt;
      if (this.trailT <= 0) {
        this.trailT = 0.035;
        const hu = UNITS[this.heroFrame];
        const key = this.heroKey;
        const ghost = this.take(key, D.unit).setOrigin(hu.ox, hu.oy).setScale(this.heroBody.scaleX, this.heroBody.scaleY).setPosition(hx, hy).setRotation(rot).setAlpha(0.45);
        this.tweens.add({ targets: ghost, alpha: 0, duration: 220, onComplete: () => this.release(key, ghost) });
      }
    }

    // Свечение под героем показывает, что сейчас действует.
    let glow = 0;
    let size = 3.6;
    if (world.raging) glow = 0xff2010;
    else if (world.on('haloUntil')) glow = 0xffe070;
    else if (world.on('stanceUntil')) glow = 0x8ab8ff;
    else if (h.shield > 0) glow = 0xffd66e;
    else if (world.on('howlUntil')) {
      glow = 0xbfd8ff;
      size = 2.6;
    }
    this.heroGlow.setVisible(glow !== 0 && !h.dead);
    if (glow !== 0) {
      this.heroGlow
        .setPosition(h.x, h.y)
        .setTint(glow)
        .setScale(size / SS)
        .setAlpha(0.5 + Math.sin(this.clock * 14) * 0.18);
    }
  }

  private syncEnemies(dt: number): void {
    const world = this.world;
    const g = this.barGfx;
    g.clear();
    let embers = 0;
    for (const v of this.enemyViews.values()) {
      const e = v.e;
      if (e.dead) continue;
      const t = world.time;
      const age = t - e.bornAt;
      const base = (e.r * UNIT_VIS) / BODY;
      const rv = e.r * UNIT_VIS;
      const rig = v.rig;
      const stun = t < e.stunUntil;
      const windup = e.state === 'windup';
      const guard = t < e.guardUntil;
      const art = this.enemyArt(e);
      // Что случилось с прошлого кадра: начал замах, ударил, выстрелил, сорвали замах.
      if (dt > 0) {
        if (windup && !v.wasWindup) rig.windup(e.t, e.facing, this.enemyMode(e));
        else if (!windup && v.wasWindup) {
          if (stun) rig.relax();
          else rig.strike(e.facing);
        } else if (!windup && e.atkAt !== v.atkSeen && t - e.atkAt < 0.12) rig.strike(e.facing);
        if (e.shotsLeft < v.shots) {
          rig.strike(e.facing, 'shoot');
          const tip = v.arms ? this.armPoint(v.arms[0], rig.out.arms[0], base, 1) : this.tipOf(v.body, v.frame);
          this.muzzle(tip.x, tip.y, e.facing, e.r / 20, 0xffc070);
        }
        v.wasWindup = windup;
        v.atkSeen = e.atkAt;
        v.shots = e.shotsLeft;
      }
      // «Танец клинков»: капитан крутится, пока готовит круговой удар.
      const whirl = e.pending === 'dance' || e.pending === 'dance2' ? this.clock * 16 : 0;
      const o = rig.update(dt, e.x, e.y, e.facing, rv, { stun, dash: e.state === 'dash', spin: whirl });
      // Появление: поднимается из-под земли.
      const rise = age < 0.35 ? 0.6 + (age / 0.35) * 0.4 : 1;
      const alpha = age < 0.35 ? age / 0.35 : 1;
      const striking = !guard && (o.strike || e.state === 'burst');
      this.setFrame(v, striking && UNITS[`${art}_atk`] ? `${art}_atk` : art);
      v.body
        .setPosition(o.x, o.y)
        .setRotation(o.rot)
        .setScale(base * o.sx * rise, base * o.sy * rise)
        .setAlpha(alpha);
      v.shadow.setPosition(e.x, e.y);
      if (v.feet) this.placeFeet(v.feet, o, rig.p, rv * rise, alpha);
      if (v.arms) this.placeArms(v.arms, o, base * rise, alpha);
      // Тяжёлые топают: пыль из-под каждого шага.
      if (o.step && rig.p.weight >= 0.8 && rig.p.feet) this.dust.explode(2, o.feet[o.step - 1].x, o.feet[o.step - 1].y);
      // След клинка у тех, кто рубит.
      if (rig.p.trail) {
        let tr = this.trails.get(e.id);
        if (!tr) this.trails.set(e.id, (tr = { pts: [], color: rig.p.trail, lx: 0, ly: 0, lrot: 0, live: false }));
        if (v.arms) {
          let li = dt > 0 ? o.arms.findIndex((a) => a.live) : -1;
          if (li < 0 && dt > 0 && whirl !== 0) li = 0;
          this.feedArmTrail(tr, li, v.arms[li], o.arms[li], base);
        } else this.feedTrail(tr, dt > 0 && (o.slashing || whirl !== 0), v.body, v.frame);
        this.drawTrail(this.trailGfx, tr, dt);
      }

      if (guard) {
        // Стойка Люция: светлый круг — «не бей».
        g.lineStyle(3, 0xfff2c0, 0.55 + Math.sin(this.clock * 16) * 0.3);
        g.strokeCircle(e.x, e.y, e.r + 16);
      }

      // Вспышка от удара и состояния: оглушение, страх, огонь, уязвимость, замедление, замах.
      let tint = 0;
      if (t - e.hitAt < 0.07) tint = 1;
      else if (t < e.stunUntil) tint = 5;
      else if (t < e.fearUntil) tint = 2;
      else if (t < e.burnUntil) tint = 6;
      else if (t < e.vulnUntil || t < e.markUntil || t < e.dazeUntil) tint = 7;
      else if (t < e.slowUntil) tint = 3;
      else if (guard) tint = 8;
      else if (e.state === 'windup') tint = 4;
      else if (e.rage) tint = 9;
      if (tint !== v.tinted) {
        v.tinted = tint;
        // Вспышка удара: высветляем, а не заливаем белым — иначе мягкая тень картинки превращается в белое облако.
        const mode: number = tint === 1 ? Phaser.TintModes.ADD : Phaser.TintModes.MULTIPLY;
        const color = STATE_TINT[tint] || e.def.tint || null;
        if (color === null) v.body.clearTint();
        else v.body.setTint(color);
        v.body.setTintMode(mode);
        this.paintArms(v.arms, color, mode);
      }
      if (e.kind === 'apostle') {
        // Аура апостола: внутри круга враги бегут быстрее.
        g.lineStyle(2, 0xff5a5a, 0.22 + Math.sin(this.clock * 5 + e.id) * 0.08);
        g.strokeCircle(e.x, e.y, 260);
      } else if (e.kind === 'bomber' && e.state === 'windup') {
        g.fillStyle(0xffc040, 0.5 + Math.sin(this.clock * 40) * 0.4);
        g.fillCircle(e.x, e.y, e.r * 0.6);
      }
      if (t < e.burnUntil && embers < 10 && Math.random() < 0.12) {
        embers++;
        this.embers.explode(1, e.x + (Math.random() - 0.5) * e.r, e.y + (Math.random() - 0.5) * e.r);
      }
      if (t < e.stunUntil) {
        g.fillStyle(0xffe070, 1);
        for (let i = 0; i < 3; i++) {
          const a = this.clock * 6 + i * 2.094;
          g.fillCircle(e.x + Math.cos(a) * e.r * 0.7, e.y - e.r - 10 + Math.sin(a) * 4, 3);
        }
      }

      if (e.kind !== 'cultist' && !e.def.boss && e.hp < e.maxHp) {
        const w = e.r * 2;
        const x = e.x - e.r;
        const y = e.y - e.r - 14;
        g.fillStyle(0x000000, 0.7);
        g.fillRect(x - 1, y - 1, w + 2, 6);
        g.fillStyle(0xd83a2a, 1);
        g.fillRect(x, y, w * clamp(e.hp / e.maxHp, 0, 1), 4);
      }
    }

    // Полоска здоровья над героем: не нужно отводить взгляд в угол экрана.
    const h = world.hero;
    if (!h.dead && !h.leap) {
      const w = 62;
      const x = h.x - w / 2;
      const y = h.y - h.r - 30;
      const frac = clamp(h.hp / h.maxHp, 0, 1);
      g.fillStyle(0x000000, 0.75);
      g.fillRect(x - 1.5, y - 1.5, w + 3, 8);
      g.fillStyle(frac < 0.3 ? 0xff4a3a : 0x58d06a, 1);
      g.fillRect(x, y, w * frac, 5);
      if (h.shield > 0) {
        g.fillStyle(0xffd66e, 1);
        g.fillRect(x, y - 3, w * clamp(h.shield / h.maxHp, 0, 1), 2);
      }
    }
  }

  /** Вещи героя, у которых есть тело: сервочереп, пси-сферы, пламя горнила. */
  private syncGear(): void {
    const world = this.world;
    const h = world.hero;
    const alive = !h.dead;

    const skull = alive && world.has('skull');
    this.skullImg.setVisible(skull);
    this.skullShadow.setVisible(skull);
    if (skull) {
      // Череп висит над левым плечом, чтобы не прятаться под полоской здоровья.
      const sx = h.x - 38 + Math.cos(this.clock * 1.6) * 6;
      const sy = h.y - 30 + Math.sin(this.clock * 2.3) * 4;
      const near = world.nearestEnemy(h.x, h.y, 380);
      const look = near ? Math.atan2(near.y - sy, near.x - sx) : 0;
      this.skullImg.setPosition(sx, sy).setRotation(Math.sin(this.clock * 1.3) * 0.15).setFlipX(near ? Math.cos(look) < 0 : false);
      this.skullShadow.setPosition(sx + 6, sy + 34).setScale(0.45 / SS);
    }

    const orbs = alive ? world.orbPositions() : [];
    for (let i = 0; i < this.psyOrbs.length; i++) {
      const img = this.psyOrbs[i];
      const o = orbs[i];
      img.setVisible(!!o);
      if (o) img.setPosition(o.x, o.y).setRotation(this.clock * 4 + i).setScale((34 + Math.sin(this.clock * 9 + i) * 4) / 96);
    }

    const fire = alive && world.has('crucible');
    for (let i = 0; i < this.crucible.length; i++) {
      const img = this.crucible[i];
      img.setVisible(fire);
      if (!fire) continue;
      const a = this.clock * 0.8 + (i / this.crucible.length) * Math.PI * 2;
      const flick = 0.85 + Math.sin(this.clock * 18 + i * 1.7) * 0.15;
      img.setPosition(h.x + Math.cos(a) * 225, h.y + Math.sin(a) * 225).setScale(0.26 * flick, 0.3 * flick).setAlpha(0.7);
    }
  }

  private syncAllies(dt: number): void {
    const world = this.world;
    for (const v of this.allyViews.values()) {
      const a = v.a;
      if (a.dead) continue;
      const age = world.time - a.bornAt;
      const base = (a.r * UNIT_VIS) / BODY;
      const rv = a.r * UNIT_VIS;
      const left = a.until - world.time;
      // Перед исчезновением союзник мигает.
      const fade = left < 1.5 ? 0.45 + Math.abs(Math.sin(this.clock * 12)) * 0.4 : a.kind === 'ghost' ? 0.9 : 1;
      const still = a.speed === 0;
      const rig = v.rig;
      if (dt > 0 && a.attackAt !== v.atkSeen) {
        v.atkSeen = a.attackAt;
        if (world.time - a.attackAt < 0.12) {
          const ranged = a.shotSpeed > 0;
          rig.strike(a.facing, ranged ? 'shoot' : undefined);
          if (ranged) {
            const tip = v.arms ? this.armPoint(v.arms[0], rig.out.arms[0], base, 1) : this.tipOf(v.body, v.frame);
            this.muzzle(tip.x, tip.y, a.facing, a.r / 20, TYPE_TINT[a.type]);
          }
        }
      }
      const o = rig.update(dt, a.x, a.y, a.facing, rv, { snap: still, turn: 16 });
      const rise = age < 0.3 ? 0.7 + (age / 0.3) * 0.3 : 1;
      const alpha = age < 0.3 ? (age / 0.3) * fade : fade;
      const name = v.frame.replace('_atk', '');
      this.setFrame(v, o.strike && !still && UNITS[`${name}_atk`] ? `${name}_atk` : name);
      v.body
        .setPosition(o.x, o.y)
        .setRotation(o.rot)
        .setScale(base * o.sx * rise, base * o.sy * rise)
        .setAlpha(alpha);
      if (v.feet) this.placeFeet(v.feet, o, rig.p, rv * rise, alpha);
      if (v.arms) this.placeArms(v.arms, o, base * rise, alpha);
      v.shadow.setPosition(a.x + 4, a.y + 6);
    }
  }

  private syncShotsAndOrbs(): void {
    const world = this.world;
    for (const img of this.shotViews.values()) img.setData('seen', false);
    for (const s of world.shots) this.shotViews.get(s.id)?.setPosition(s.x, s.y).setData('seen', true);
    for (const [id, img] of this.shotViews) {
      if (img.getData('seen')) continue;
      this.sparks.explode(3, img.x, img.y);
      this.release('bolt', img);
      this.shotViews.delete(id);
    }

    for (const v of this.heroShotViews.values()) v.img.setData('seen', false);
    for (const s of world.heroShots) {
      const v = this.heroShotViews.get(s.id);
      if (!v) continue;
      v.img.setPosition(s.x, s.y).setData('seen', true);
      if (v.key === 'u_psybolt') v.img.setAlpha(0.85 + Math.sin(this.clock * 30 + s.id) * 0.15);
    }
    for (const [id, v] of this.heroShotViews) {
      if (v.img.getData('seen')) continue;
      if (v.key === 'u_psybolt') this.sparks.explode(2, v.img.x, v.img.y);
      this.release(v.key, v.img);
      this.heroShotViews.delete(id);
    }

    for (const o of this.orbViews.values()) o.img.setData('seen', false);
    for (const o of world.orbs) {
      if (o.dead) continue;
      const view = this.orbViews.get(o.id) ?? this.addOrb(o);
      view.img.setPosition(o.x, o.y).setData('seen', true);
      if (o.heal > 0) view.img.setScale((15 + Math.sin(this.clock * 5 + o.id) * 1.5) / BODY);
      else view.img.setAlpha(0.75 + Math.sin(this.clock * 6 + o.id) * 0.25);
    }
    for (const [id, o] of this.orbViews) {
      if (o.img.getData('seen')) continue;
      this.release(o.key, o.img);
      this.orbViews.delete(id);
    }
  }

  /** Зоны на земле, красные метки ударов врагов и короткие вспышки. */
  private drawGround(): void {
    const world = this.world;
    const z = this.zoneGfx;
    z.clear();
    for (const v of this.zoneViews.values()) v.img.setData('seen', false);
    for (const zone of world.zones) {
      const a = clamp(zone.until - world.time, 0, 1);
      let v = this.zoneViews.get(zone.id);
      if (!v) {
        const key = ZONE_ART[zone.kind];
        const img = this.take(key, zone.kind === 'banner' ? D.unit : D.zone);
        const u = UNITS[key.slice(2)];
        img.setOrigin(u.ox, u.oy).setRotation(zone.kind === 'pool' ? zone.id * 1.3 : 0).setAlpha(0);
        if (zone.kind === 'fire' || zone.kind === 'rift') img.setBlendMode(Phaser.BlendModes.ADD);
        v = { img, key };
        this.zoneViews.set(zone.id, v);
        if (zone.kind === 'banner') this.dust.explode(10, zone.x, zone.y);
      }
      const img = v.img;
      img.setData('seen', true);
      // Появляется за 0,2 с, гаснет в последнюю секунду.
      const fadeIn = Math.min(1, img.alpha + 0.12);
      if (zone.kind === 'fire') {
        const flick = 0.8 + Math.sin(this.clock * 20 + zone.id) * 0.2;
        z.fillStyle(0xff5a10, 0.18 * a * flick);
        z.fillCircle(zone.x, zone.y, zone.r);
        const s = (zone.r * 2.2) / 160;
        img.setPosition(zone.x, zone.y).setScale(s * (0.95 + flick * 0.08), s * (0.9 + flick * 0.2)).setAlpha(Math.min(fadeIn, a) * 0.9);
      } else if (zone.kind === 'banner') {
        z.fillStyle(0xffd66e, 0.07 * a);
        z.fillCircle(zone.x, zone.y, zone.r);
        z.lineStyle(4, 0xffd66e, (0.5 + Math.sin(this.clock * 4) * 0.2) * a);
        z.strokeCircle(zone.x, zone.y, zone.r);
        img.setPosition(zone.x, zone.y).setScale(96 / 150).setRotation(Math.sin(this.clock * 2.2) * 0.05).setAlpha(Math.min(fadeIn, a));
      } else if (zone.kind === 'mine') {
        // Мина: мигает, пока взводится, потом горит ровно.
        const armed = zone.tick <= 0;
        const blink = armed ? 0.9 : 0.4 + Math.abs(Math.sin(this.clock * 14)) * 0.5;
        z.lineStyle(2, 0xffa030, 0.35 * blink);
        z.strokeCircle(zone.x, zone.y, zone.blast ?? 120);
        z.fillStyle(0xff5a10, 0.5 * blink);
        z.fillCircle(zone.x, zone.y, 7);
        img.setPosition(zone.x, zone.y).setScale(34 / 64).setRotation(zone.id).setAlpha(fadeIn);
      } else if (zone.kind === 'rift') {
        z.fillStyle(0x3a0a5a, 0.35 * a);
        z.fillCircle(zone.x, zone.y, zone.r);
        z.lineStyle(3, 0xb44aff, 0.5 * a);
        z.strokeCircle(zone.x, zone.y, zone.r * (0.9 + Math.sin(this.clock * 6) * 0.08));
        img.setPosition(zone.x, zone.y).setRotation(-this.clock * 2.4).setScale((zone.r * 1.9) / 160).setAlpha(Math.min(fadeIn, a));
      } else {
        z.lineStyle(3, 0xa01010, 0.45 * a);
        z.strokeCircle(zone.x, zone.y, zone.r);
        img.setPosition(zone.x, zone.y).setScale((zone.r * 2.3) / 160).setAlpha(Math.min(fadeIn, a) * 0.9);
      }
    }
    for (const [id, v] of this.zoneViews) {
      if (v.img.getData('seen')) continue;
      this.release(v.key, v.img);
      this.zoneViews.delete(id);
    }
    this.drawPrisoner(z);

    const g = this.teleGfx;
    g.clear();
    for (const t of world.teles) {
      if (t.cancelled) continue;
      const k = clamp(t.t / t.dur, 0, 1);
      const warp = t.type === 'warp';
      this.drawTele(g, t, k, warp ? 0xb44aff : 0xff2a1a, warp ? 0xd89aff : 0xff6a50, 0.15, 0.3 + k * 0.15, 0.9);
    }

    const f = this.fxGfx;
    f.clear();
    for (const s of this.shapes) {
      const a = 1 - s.t / s.dur;
      if (s.kind === 'tele' && s.tele) {
        this.drawTele(f, s.tele, 1, 0xfff0e0, 0xffffff, 0, 0.5 * a, 0);
      } else if (s.kind === 'cone') {
        const reach = s.r * (0.35 + 0.65 * Math.min(1, (s.t / s.dur) * 2.2));
        f.fillStyle(s.color, 0.4 * a);
        f.slice(s.x, s.y, reach, s.angle - s.half, s.angle + s.half, false);
        f.fillPath();
        f.lineStyle(5, 0xffffff, 0.6 * a);
        f.beginPath();
        f.arc(s.x, s.y, reach, s.angle - s.half, s.angle + s.half, false);
        f.strokePath();
      } else if (s.pts) {
        f.lineStyle(s.w * 2.4, s.color, 0.25 * a);
        this.polyline(f, s.pts);
        f.lineStyle(s.w, 0xffffff, 0.9 * a);
        this.polyline(f, s.pts);
      } else {
        f.lineStyle(s.w * (0.4 + 0.6 * a), s.color, 0.55 * a);
        f.lineBetween(s.x, s.y, s.x2, s.y2);
      }
    }
  }

  /** Пленник: картинка, кольцо прогресса и стрелка у края экрана, если его не видно. */
  private drawPrisoner(z: Phaser.GameObjects.Graphics): void {
    const p = this.world.prisoner;
    if (this.prisonerView && this.prisonerView.id !== p?.id) {
      this.release(this.prisonerView.key, this.prisonerView.img);
      this.prisonerView = null;
    }
    if (!p) return;
    if (!this.prisonerView) {
      const { body, key } = this.unit('prisoner', D.unit, 26, UNIT_VIS);
      this.prisonerView = { id: p.id, img: body, key };
      this.dust.explode(10, p.x, p.y);
    }
    const bob = Math.sin(this.clock * 3) * 0.03;
    const s = (26 * UNIT_VIS) / BODY;
    this.prisonerView.img.setPosition(p.x, p.y).setScale(s * (1 + bob)).setRotation(0);
    const pulse = 0.5 + Math.sin(this.clock * 5) * 0.2;
    z.lineStyle(3, 0xffd66e, pulse);
    z.strokeCircle(p.x, p.y, 110);
    if (p.progress > 0) {
      z.lineStyle(6, 0x8fe39a, 0.95);
      z.beginPath();
      z.arc(p.x, p.y, 56, -Math.PI / 2, -Math.PI / 2 + p.progress * Math.PI * 2, false);
      z.strokePath();
    }
    // Стрелка у края экрана, если клетка за кадром.
    const view = this.cameras.main.worldView;
    if (view.contains(p.x, p.y)) return;
    const m = 40;
    const ax = clamp(p.x, view.x + m, view.right - m);
    const ay = clamp(p.y, view.y + m, view.bottom - m);
    const ang = Math.atan2(p.y - ay, p.x - ax);
    const len = 22;
    z.fillStyle(0xffd66e, 0.85);
    z.fillTriangle(
      ax + Math.cos(ang) * len, ay + Math.sin(ang) * len,
      ax + Math.cos(ang + 2.5) * len * 0.7, ay + Math.sin(ang + 2.5) * len * 0.7,
      ax + Math.cos(ang - 2.5) * len * 0.7, ay + Math.sin(ang - 2.5) * len * 0.7,
    );
  }

  private polyline(g: Phaser.GameObjects.Graphics, pts: number[]): void {
    g.beginPath();
    g.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    g.strokePath();
  }

  private drawTele(g: Phaser.GameObjects.Graphics, t: Telegraph, k: number, color: number, edge: number, baseA: number, fillA: number, lineA: number): void {
    if (t.shape === 'circle') {
      if (baseA > 0) {
        g.fillStyle(color, baseA);
        g.fillCircle(t.x, t.y, t.size);
      }
      g.fillStyle(color, fillA);
      g.fillCircle(t.x, t.y, t.size * k);
      if (lineA > 0) {
        g.lineStyle(3, edge, lineA);
        g.strokeCircle(t.x, t.y, t.size);
      }
      return;
    }
    if (t.shape === 'cone') {
      if (baseA > 0) {
        g.fillStyle(color, baseA);
        g.slice(t.x, t.y, t.size, t.angle - t.half, t.angle + t.half, false);
        g.fillPath();
      }
      g.fillStyle(color, fillA);
      g.slice(t.x, t.y, t.size * k, t.angle - t.half, t.angle + t.half, false);
      g.fillPath();
      if (lineA > 0) {
        g.lineStyle(3, edge, lineA);
        g.slice(t.x, t.y, t.size, t.angle - t.half, t.angle + t.half, false);
        g.strokePath();
      }
      return;
    }
    // Линия: прицел стрелка (тонкая) или дорожка рывка (широкая).
    const cos = Math.cos(t.angle);
    const sin = Math.sin(t.angle);
    if (t.half < 10) {
      g.lineStyle(3, edge, 0.25 + k * 0.6);
      g.lineBetween(t.x, t.y, t.x + cos * t.size, t.y + sin * t.size);
      return;
    }
    this.lane(g, t.x, t.y, cos, sin, t.size, t.half, color, baseA + 0.06);
    this.lane(g, t.x, t.y, cos, sin, t.size * k, t.half, color, fillA);
  }

  private lane(g: Phaser.GameObjects.Graphics, x: number, y: number, cos: number, sin: number, len: number, half: number, color: number, alpha: number): void {
    const px = -sin * half;
    const py = cos * half;
    g.fillStyle(color, alpha);
    g.beginPath();
    g.moveTo(x + px, y + py);
    g.lineTo(x + cos * len + px, y + sin * len + py);
    g.lineTo(x + cos * len - px, y + sin * len - py);
    g.lineTo(x - px, y - py);
    g.closePath();
    g.fillPath();
  }

  /** Прицел способности, когда игрок тянет её кнопку. */
  private drawAim(): void {
    const g = this.aimGfx;
    g.clear();
    const held = this.bridge.aim();
    if (!held) return;
    const h = this.world.hero;
    const def = h.def.abilities[held.slot];
    const aim = held.aim;
    const range = def.range ?? 300;
    const gold = 0xffd66e;
    if (def.aim === 'point') {
      const d = range * clamp(aim.power, 0.25, 1);
      const p = this.world.clampToArena(h.x + aim.dx * d, h.y + aim.dy * d, h.r);
      const r = def.area ?? 120;
      g.lineStyle(4, gold, 0.55);
      g.lineBetween(h.x, h.y, p.x, p.y);
      g.fillStyle(gold, 0.16);
      g.fillCircle(p.x, p.y, r);
      g.lineStyle(3, gold, 0.9);
      g.strokeCircle(p.x, p.y, r);
      g.lineStyle(2, gold, 0.25);
      g.strokeCircle(h.x, h.y, range);
      return;
    }
    const angle = Math.atan2(aim.dy, aim.dx);
    if (def.cone) {
      g.fillStyle(gold, 0.18);
      g.slice(h.x, h.y, range, angle - def.cone, angle + def.cone, false);
      g.fillPath();
      g.lineStyle(3, gold, 0.9);
      g.slice(h.x, h.y, range, angle - def.cone, angle + def.cone, false);
      g.strokePath();
      return;
    }
    const len = def.full ? range : range * clamp(aim.power, 0.25, 1);
    const half = def.area ?? 40;
    this.lane(g, h.x, h.y, aim.dx, aim.dy, len, half, gold, 0.2);
    g.lineStyle(3, gold, 0.9);
    const px = -aim.dy * half;
    const py = aim.dx * half;
    g.lineBetween(h.x + px, h.y + py, h.x + aim.dx * len + px, h.y + aim.dy * len + py);
    g.lineBetween(h.x - px, h.y - py, h.x + aim.dx * len - px, h.y + aim.dy * len - py);
    g.lineBetween(h.x + aim.dx * len + px, h.y + aim.dy * len + py, h.x + aim.dx * len - px, h.y + aim.dy * len - py);
  }

  private followCamera(dt: number): void {
    const h = this.world.hero;
    const k = 1 - Math.exp(-9 * dt);
    this.camX += (h.x - this.camX) * k;
    this.camY += (h.y - this.camY) * k;
    this.cameras.main.centerOn(this.camX, this.camY);
  }
}
