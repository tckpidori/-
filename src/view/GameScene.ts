import * as Phaser from 'phaser';
import { clamp } from '../core/math';
import { KHARN_NUM } from '../data/hero';
import { ARENA, PILLARS } from '../data/rounds';
import type { AudioKit } from '../platform/audio';
import { haptic } from '../platform/telegram';
import type { Aim, Enemy, MoveInput, Orb, Shot, Telegraph, World } from '../sim/World';
import { SPRITE_KEY, SS, buildTextures } from './textures';

/** Высота видимой области в игровых единицах. Ширина зависит от экрана. */
export const VIEW_H = 560;
const MIN_VIEW_W = 900;
/** Герой рисуется чуть крупнее своего круга столкновений, чтобы читаться на телефоне. */
const HERO_SCALE = 1.2;
const STEP = 1 / 60;

/** Всё, что сцене нужно знать о внешнем мире. */
export interface SceneBridge {
  world(): World;
  input(): MoveInput;
  aim(): Aim | null;
  paused(): boolean;
  audio: AudioKit;
  onFrame(): void;
}

interface EnemyView {
  e: Enemy;
  body: Phaser.GameObjects.Image;
  shadow: Phaser.GameObjects.Image;
  tinted: number;
}

interface FloatText {
  text: Phaser.GameObjects.Text;
  t: number;
  dur: number;
  vx: number;
  vy: number;
}

interface Flash {
  tele: Telegraph;
  t: number;
}

const D = { ground: 0, decal: 1, tele: 3, orb: 4, shadow: 5, unit: 10, hero: 11, axe: 12, shot: 13, fx: 14, bars: 15, text: 16 } as const;

export class GameScene extends Phaser.Scene {
  private bridge!: SceneBridge;
  private world!: World;
  private unsub: Array<() => void> = [];
  private acc = 0;
  private hitStop = 0;
  private clock = 0;

  private enemyViews = new Map<number, EnemyView>();
  private shotViews = new Map<number, Phaser.GameObjects.Image>();
  private orbViews = new Map<number, Phaser.GameObjects.Image>();
  private pools = new Map<string, Phaser.GameObjects.Image[]>();
  private decals: Phaser.GameObjects.Image[] = [];
  private decalNext = 0;
  private floats: FloatText[] = [];
  private textPool: Phaser.GameObjects.Text[] = [];
  private flashes: Flash[] = [];
  private numbersThisFrame = 0;

  private teleGfx!: Phaser.GameObjects.Graphics;
  private barGfx!: Phaser.GameObjects.Graphics;
  private aimGfx!: Phaser.GameObjects.Graphics;
  private blood!: Phaser.GameObjects.Particles.ParticleEmitter;
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
  private dust!: Phaser.GameObjects.Particles.ParticleEmitter;

  private heroBody!: Phaser.GameObjects.Image;
  private heroShadow!: Phaser.GameObjects.Image;
  private heroRing!: Phaser.GameObjects.Image;
  private heroGlow!: Phaser.GameObjects.Image;
  private axe!: Phaser.GameObjects.Image;
  /** Время с последнего удара — для доводки топора. */
  private sinceHit = 9;
  private camX = 0;
  private camY = 0;

  constructor() {
    super('game');
  }

  init(data: { bridge: SceneBridge }): void {
    this.bridge = data.bridge;
  }

  create(): void {
    buildTextures(this);
    const cam = this.cameras.main;
    cam.setBackgroundColor('#080706');
    cam.setBounds(0, 0, ARENA.width, ARENA.height);

    // Земля и стены арены.
    this.add
      .tileSprite(ARENA.width / 2, ARENA.height / 2, ARENA.width * SS, ARENA.height * SS, 'ground')
      .setScale(1 / SS)
      .setDepth(D.ground);
    const walls = this.add.graphics().setDepth(D.ground);
    const w = ARENA.wall;
    walls.fillStyle(0x0d0c0a, 1);
    walls.fillRect(0, 0, ARENA.width, w);
    walls.fillRect(0, ARENA.height - w, ARENA.width, w);
    walls.fillRect(0, 0, w, ARENA.height);
    walls.fillRect(ARENA.width - w, 0, w, ARENA.height);
    walls.lineStyle(6, 0x6a6257, 1);
    walls.strokeRect(w, w, ARENA.width - w * 2, ARENA.height - w * 2);
    walls.lineStyle(2, 0x000000, 0.6);
    walls.strokeRect(w + 5, w + 5, ARENA.width - w * 2 - 10, ARENA.height - w * 2 - 10);

    for (const p of PILLARS) {
      this.add.image(p.x + 10, p.y + 14, 'shadow').setScale((p.r * 2.7) / 64 / SS).setDepth(D.shadow).setAlpha(0.9);
      this.add
        .image(p.x, p.y, 'pillar')
        .setScale((p.r * 2) / 188 / SS)
        .setRotation((p.x * 0.01) % 6)
        .setDepth(D.unit + 3);
    }

    this.teleGfx = this.add.graphics().setDepth(D.tele);
    this.barGfx = this.add.graphics().setDepth(D.bars);
    this.aimGfx = this.add.graphics().setDepth(D.tele + 1);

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

    // Герой.
    this.heroShadow = this.add.image(0, 0, 'shadow').setScale(1.1 / SS).setDepth(D.shadow);
    this.heroRing = this.add.image(0, 0, 'heroRing').setScale((0.82 * HERO_SCALE) / SS).setDepth(D.shadow);
    this.heroGlow = this.add
      .image(0, 0, 'glow')
      .setScale(3.4 / SS)
      .setTint(0xff2010)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(D.shadow)
      .setVisible(false);
    this.heroBody = this.add.image(0, 0, 'hero').setScale(1 / SS).setDepth(D.hero);
    this.axe = this.add.image(0, 0, 'axe').setScale(1 / SS).setOrigin(0.08, 0.5).setDepth(D.axe);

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
    for (const v of this.enemyViews.values()) this.releaseEnemy(v);
    this.enemyViews.clear();
    for (const s of this.shotViews.values()) this.release('bolt', s);
    this.shotViews.clear();
    for (const o of this.orbViews.values()) this.release('glow', o);
    this.orbViews.clear();
    for (const d of this.decals) d.setVisible(false);
    for (const f of this.floats) {
      f.text.setVisible(false);
      this.textPool.push(f.text);
    }
    this.floats = [];
    this.flashes = [];
    this.acc = 0;
    this.hitStop = 0;
    this.sinceHit = 9;

    this.world = world;
    const h = world.hero;
    this.camX = h.x;
    this.camY = h.y;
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
          this.releaseEnemy(v);
          return;
        }
        const big = enemy.r > 24;
        this.blood.explode(big ? 26 : 9, enemy.x, enemy.y);
        this.addDecal(enemy.x, enemy.y, enemy.r);
        audio.play('kill');
        if (big) {
          this.cameras.main.shake(160, 0.006);
          this.hitStop = Math.max(this.hitStop, 0.05);
        }
        v.shadow.setVisible(false);
        v.body.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
        this.tweens.add({
          targets: v.body,
          alpha: 0,
          scale: v.body.scale * 1.35,
          duration: 140,
          onComplete: () => this.releaseEnemy(v),
        });
      }),
    );
    on.push(
      ev.on('hit', ({ enemy, amount, crit }) => {
        this.blood.explode(crit ? 7 : 3, enemy.x, enemy.y);
        if (this.numbersThisFrame < 8) {
          this.numbersThisFrame++;
          this.floatText(enemy.x, enemy.y - enemy.r - 6, String(Math.round(amount)), crit ? '#ffd23a' : '#ffffff', crit ? 30 : 21);
        }
        audio.play(crit ? 'crit' : 'hit');
      }),
    );
    on.push(ev.on('swingStart', () => audio.play('swing')));
    on.push(
      ev.on('heroAttack', ({ angle, crit, hits }) => {
        this.sinceHit = 0;
        this.slashFx(h.x, h.y, angle, (h.def.attackRange + 22) / 134, crit ? 0xffd23a : 0xffffff, 150);
        if (hits > 0) {
          if (crit) {
            this.cameras.main.shake(110, 0.005);
            this.hitStop = Math.max(this.hitStop, 0.045);
            haptic('medium');
          } else haptic('light');
        }
      }),
    );
    on.push(
      ev.on('heroHurt', ({ amount }) => {
        this.cameras.main.shake(120, clamp(amount / 9000 + 0.003, 0.003, 0.014));
        this.floatText(h.x, h.y - 44, `−${Math.round(amount)}`, '#ff5a4a', 23);
        this.blood.explode(5, h.x, h.y);
        audio.play('hurt');
        haptic(amount > 60 ? 'heavy' : 'medium');
      }),
    );
    on.push(ev.on('heal', ({ amount }) => this.floatText(h.x, h.y - 60, `+${Math.round(amount)}`, '#66ff8a', 24)));
    on.push(
      ev.on('cast', ({ slot, hits }) => {
        if (slot === 'q') {
          // Круговой удар: два серпа навстречу и красное кольцо.
          const s = (KHARN_NUM.q.radius + 10) / 134;
          this.slashFx(h.x, h.y, h.facing, s, 0xff3a2a, 260, Math.PI * 1.6);
          this.slashFx(h.x, h.y, h.facing + Math.PI, s, 0xff3a2a, 260, Math.PI * 1.6);
          this.waveFx(h.x, h.y, KHARN_NUM.q.radius, 0xff4030, 240);
          audio.play('q');
          if (hits > 0) {
            this.cameras.main.shake(140, 0.007);
            this.hitStop = Math.max(this.hitStop, 0.06);
            haptic('heavy');
          }
        } else if (slot === 'w') {
          audio.play('leap');
          this.dust.explode(8, h.x, h.y);
        } else if (slot === 'e') {
          for (let i = 0; i < 3; i++) {
            this.time.delayedCall(i * 90, () => this.waveFx(h.x, h.y, KHARN_NUM.e.radius, 0xffe9a0, 420));
          }
          this.cameras.main.shake(380, 0.006);
          audio.play('roar');
          haptic('heavy');
        } else {
          this.waveFx(h.x, h.y, 260, 0xff2010, 500);
          this.cameras.main.flash(260, 150, 10, 5);
          audio.play('rage');
          haptic('heavy');
        }
      }),
    );
    on.push(
      ev.on('leapLand', ({ x, y, radius, hits }) => {
        this.waveFx(x, y, radius, 0xffffff, 300);
        this.dust.explode(22, x, y);
        this.sparks.explode(10, x, y);
        this.cameras.main.shake(200, hits > 0 ? 0.012 : 0.007);
        this.hitStop = Math.max(this.hitStop, hits > 0 ? 0.07 : 0);
        audio.play('land');
        haptic('heavy');
      }),
    );
    on.push(
      ev.on('rageEnd', ({ healed }) => {
        if (healed > 0) this.floatText(h.x, h.y - 60, `+${Math.round(healed)}`, '#66ff8a', 28);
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
    on.push(
      ev.on('teleStart', ({ tele }) => {
        if (tele.dmg > 0 || tele.half > 10) audio.play('warn');
      }),
    );
    on.push(
      ev.on('teleFire', ({ tele }) => {
        if (tele.dmg <= 0) return;
        this.flashes.push({ tele, t: 0 });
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

    for (const e of world.enemies) this.addEnemy(e);
  }

  // ───────────────────────── пулы объектов ─────────────────────────

  private take(key: string, depth: number): Phaser.GameObjects.Image {
    const pool = this.pools.get(key);
    const img = pool?.pop() ?? this.add.image(0, 0, key);
    img.setActive(true).setVisible(true).setDepth(depth).setAlpha(1).setRotation(0).setScale(1 / SS);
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

  private addEnemy(e: Enemy): void {
    if (this.enemyViews.has(e.id)) return;
    const body = this.take(SPRITE_KEY[e.kind], e.def.boss ? D.unit + 1 : D.unit);
    const shadow = this.take('shadow', D.shadow).setScale((e.r * 2.6) / 64 / SS);
    body.setPosition(e.x, e.y).setAlpha(0);
    shadow.setPosition(e.x + 4, e.y + 6);
    this.enemyViews.set(e.id, { e, body, shadow, tinted: 0 });
  }

  private releaseEnemy(v: EnemyView): void {
    this.release(SPRITE_KEY[v.e.kind], v.body);
    this.release('shadow', v.shadow);
  }

  private addShot(s: Shot): void {
    const img = this.take('bolt', D.shot).setBlendMode(Phaser.BlendModes.ADD);
    img.setPosition(s.x, s.y).setRotation(Math.atan2(s.vy, s.vx)).setScale(1.2 / SS);
    this.shotViews.set(s.id, img);
  }

  private addOrb(o: Orb): Phaser.GameObjects.Image {
    const img = this.take('glow', D.orb).setBlendMode(Phaser.BlendModes.ADD).setTint(0xffc64a);
    img.setScale(clamp(0.2 + o.xp / 60, 0.24, 0.7) / SS);
    this.orbViews.set(o.id, img);
    return img;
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
      .setAlpha(0.75);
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
      onComplete: () => {
        img.setOrigin(0.5);
        this.release('slash', img);
      },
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

  // ───────────────────────── кадр ─────────────────────────

  update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs, 100) / 1000;
    const world = this.world;
    this.numbersThisFrame = 0;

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
      this.sinceHit += dt;
      this.stepFloats(dt);
    }

    this.syncHero();
    this.syncEnemies();
    this.syncShotsAndOrbs();
    this.drawGround(dt);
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

  private syncHero(): void {
    const world = this.world;
    const h = world.hero;
    let lift = 0;
    let grow = 1;
    if (h.leap) {
      const k = clamp(h.leap.t / h.leap.dur, 0, 1);
      const arc = Math.sin(k * Math.PI);
      lift = arc * 70;
      grow = 1 + arc * 0.35;
    }
    this.heroShadow.setPosition(h.x + 4, h.y + 7).setScale((1.1 * HERO_SCALE * (1 - (grow - 1) * 0.8)) / SS).setAlpha(h.dead ? 0 : 1);
    this.heroRing.setPosition(h.x, h.y).setAlpha(h.dead || h.leap ? 0 : 0.85);
    this.heroBody.setPosition(h.x, h.y - lift).setRotation(h.facing).setScale((grow * HERO_SCALE) / SS).setVisible(!h.dead);

    const hurt = world.time - h.hurtAt < 0.09;
    if (hurt) this.heroBody.setTint(0xff5a4a).setTintMode(Phaser.TintModes.FILL);
    else if (world.raging) this.heroBody.setTint(0xff9a8a).setTintMode(Phaser.TintModes.MULTIPLY);
    else this.heroBody.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);

    this.heroGlow.setVisible(world.raging && !h.dead);
    if (world.raging) {
      this.heroGlow.setPosition(h.x, h.y).setAlpha(0.55 + Math.sin(this.clock * 14) * 0.2);
    }

    // Топор: в покое на плече, в замахе отведён назад, после удара проносится по дуге.
    let axeAngle: number;
    if (h.swing >= 0) {
      const p = 1 - h.swing / Math.max(0.001, h.swingDur);
      axeAngle = h.swingAngle - 0.7 - p * 0.9;
    } else if (this.sinceHit < 0.16) {
      const k = this.sinceHit / 0.16;
      const ease = 1 - (1 - k) * (1 - k);
      axeAngle = h.swingAngle - 1.6 + ease * 3.0;
    } else if (h.leap) {
      axeAngle = h.facing - 2.2;
    } else {
      axeAngle = h.facing + 0.95;
    }
    this.axe
      .setPosition(h.x + Math.cos(axeAngle) * 13 * grow, h.y - lift + Math.sin(axeAngle) * 13 * grow)
      .setRotation(axeAngle)
      .setScale((grow * HERO_SCALE) / SS)
      .setVisible(!h.dead);
  }

  private syncEnemies(): void {
    const world = this.world;
    const g = this.barGfx;
    g.clear();
    for (const v of this.enemyViews.values()) {
      const e = v.e;
      if (e.dead) continue;
      const age = world.time - e.bornAt;
      v.body.setPosition(e.x, e.y).setRotation(e.facing).setAlpha(age < 0.35 ? age / 0.35 : 1);
      v.shadow.setPosition(e.x + 4, e.y + 6);

      // Вспышка от удара, страх, замедление.
      let tint = 0;
      if (world.time - e.hitAt < 0.07) tint = 1;
      else if (world.time < e.fearUntil) tint = 2;
      else if (world.time < e.slowUntil) tint = 3;
      else if (e.state === 'windup') tint = 4;
      if (tint !== v.tinted) {
        v.tinted = tint;
        if (tint === 1) v.body.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
        else if (tint === 2) v.body.setTint(0xfff08a).setTintMode(Phaser.TintModes.MULTIPLY);
        else if (tint === 3) v.body.setTint(0x9ac0ff).setTintMode(Phaser.TintModes.MULTIPLY);
        else if (tint === 4) v.body.setTint(0xffb0a0).setTintMode(Phaser.TintModes.MULTIPLY);
        else v.body.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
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
  }

  private syncShotsAndOrbs(): void {
    const world = this.world;
    for (const [id, img] of this.shotViews) {
      img.setData('seen', false);
      void id;
    }
    for (const s of world.shots) {
      const img = this.shotViews.get(s.id);
      if (!img) continue;
      img.setPosition(s.x, s.y).setData('seen', true);
    }
    for (const [id, img] of this.shotViews) {
      if (!img.getData('seen')) {
        this.sparks.explode(3, img.x, img.y);
        this.release('bolt', img);
        this.shotViews.delete(id);
      }
    }

    for (const img of this.orbViews.values()) img.setData('seen', false);
    for (const o of world.orbs) {
      const img = this.orbViews.get(o.id) ?? this.addOrb(o);
      img.setPosition(o.x, o.y).setData('seen', true);
      img.setAlpha(0.75 + Math.sin(this.clock * 6 + o.id) * 0.25);
    }
    for (const [id, img] of this.orbViews) {
      if (!img.getData('seen')) {
        this.release('glow', img);
        this.orbViews.delete(id);
      }
    }
  }

  /** Красные зоны атак врагов, лужи крови и вспышки сработавших ударов. */
  private drawGround(dt: number): void {
    const world = this.world;
    const g = this.teleGfx;
    g.clear();

    for (const z of world.zones) {
      const left = z.until - world.time;
      const a = clamp(left, 0, 1);
      g.fillStyle(0x5e0808, 0.45 * a);
      g.fillCircle(z.x, z.y, z.r);
      g.lineStyle(3, 0xa01010, 0.6 * a);
      g.strokeCircle(z.x, z.y, z.r);
    }

    for (const t of world.teles) {
      if (t.cancelled) continue;
      const k = clamp(t.t / t.dur, 0, 1);
      this.drawTele(g, t, k, 0xff2a1a, 0.15, 0.3 + k * 0.15, 0.9);
    }

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.t += dt;
      const a = 1 - f.t / 0.2;
      if (a <= 0) {
        this.flashes.splice(i, 1);
        continue;
      }
      this.drawTele(g, f.tele, 1, 0xfff0e0, 0, 0.6 * a, 0);
    }
  }

  private drawTele(g: Phaser.GameObjects.Graphics, t: Telegraph, k: number, color: number, baseA: number, fillA: number, lineA: number): void {
    if (t.shape === 'circle') {
      if (baseA > 0) {
        g.fillStyle(color, baseA);
        g.fillCircle(t.x, t.y, t.size);
      }
      g.fillStyle(color, fillA);
      g.fillCircle(t.x, t.y, t.size * k);
      if (lineA > 0) {
        g.lineStyle(3, 0xff6a50, lineA);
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
        g.lineStyle(3, 0xff6a50, lineA);
        g.slice(t.x, t.y, t.size, t.angle - t.half, t.angle + t.half, false);
        g.strokePath();
      }
      return;
    }
    // Линия: прицел стрелка (тонкая) или дорожка рывка (широкая).
    const cos = Math.cos(t.angle);
    const sin = Math.sin(t.angle);
    if (t.half < 10) {
      g.lineStyle(3, 0xff5040, 0.25 + k * 0.6);
      g.lineBetween(t.x, t.y, t.x + cos * t.size, t.y + sin * t.size);
      return;
    }
    const quad = (len: number, alpha: number): void => {
      const px = -sin * t.half;
      const py = cos * t.half;
      g.fillStyle(color, alpha);
      g.beginPath();
      g.moveTo(t.x + px, t.y + py);
      g.lineTo(t.x + cos * len + px, t.y + sin * len + py);
      g.lineTo(t.x + cos * len - px, t.y + sin * len - py);
      g.lineTo(t.x - px, t.y - py);
      g.closePath();
      g.fillPath();
    };
    quad(t.size, baseA + 0.06);
    quad(t.size * k, fillA);
  }

  /** Прицел прыжка, когда игрок тянет кнопку. */
  private drawAim(): void {
    const g = this.aimGfx;
    g.clear();
    const aim = this.bridge.aim();
    if (!aim) return;
    const h = this.world.hero;
    const n = KHARN_NUM.w;
    const d = n.range * clamp(aim.power, 0.25, 1);
    const p = this.world.clampToArena(h.x + aim.dx * d, h.y + aim.dy * d, h.r);
    g.lineStyle(4, 0xffd66e, 0.55);
    g.lineBetween(h.x, h.y, p.x, p.y);
    g.fillStyle(0xffd66e, 0.16);
    g.fillCircle(p.x, p.y, n.radius);
    g.lineStyle(3, 0xffd66e, 0.9);
    g.strokeCircle(p.x, p.y, n.radius);
    g.lineStyle(2, 0xffd66e, 0.25);
    g.strokeCircle(h.x, h.y, n.range);
  }

  private followCamera(dt: number): void {
    const h = this.world.hero;
    const k = 1 - Math.exp(-9 * dt);
    this.camX += (h.x - this.camX) * k;
    this.camY += (h.y - this.camY) * k;
    this.cameras.main.centerOn(this.camX, this.camY);
  }
}
