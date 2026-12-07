import * as Phaser from 'phaser';
import type { AbilitySlot } from './data/hero';
import { AudioKit } from './platform/audio';
import { haptic, loadTelegram, safeInsets } from './platform/telegram';
import { World, type Aim } from './sim/World';
import { Hud } from './ui/hud';
import './ui/hud.css';
import { GameScene, type SceneBridge } from './view/GameScene';

/**
 * «Клятва Терры», Этап 0: прототип боя.
 * Здесь только сборка частей: мир (правила), сцена (картинка), интерфейс (HTML), Telegram.
 */

const stage = document.getElementById('stage') as HTMLElement;
const audio = new AudioKit();

let world = new World(newSeed());
let started = false;
let pausedByUser = false;
let rotated = false;
let over = false;

function newSeed(): number {
  return (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0;
}

function isPaused(): boolean {
  return !started || pausedByUser || over || world.pendingTalent !== null || document.hidden;
}

// ───────────────────────── поворот и размеры ─────────────────────────

/** Координаты касания → координаты сцены. Сцена может быть повёрнута на 90°. */
function toLocal(clientX: number, clientY: number): { x: number; y: number } {
  return rotated ? { x: clientY, y: window.innerWidth - clientX } : { x: clientX, y: clientY };
}

let game: Phaser.Game | null = null;

function layout(): void {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  rotated = vh > vw;
  const w = rotated ? vh : vw;
  const h = rotated ? vw : vh;
  stage.style.width = `${w}px`;
  stage.style.height = `${h}px`;
  stage.style.transform = rotated ? `translate(${vw}px, 0) rotate(90deg)` : '';

  // Единица размера интерфейса: 1% высоты сцены, но не крупнее, чем нужно пальцу.
  const u = Math.min(h / 100, w / 215, 6.4);
  stage.style.setProperty('--u', `${u}px`);

  const s = safeInsets();
  // При повороте левый край сцены — это верх телефона, правый — низ.
  const pad = rotated
    ? { l: s.top, r: s.bottom, t: s.right, b: s.left }
    : { l: s.left, r: s.right, t: s.top, b: s.bottom };
  stage.style.setProperty('--pl', `${pad.l}px`);
  stage.style.setProperty('--pr', `${pad.r}px`);
  stage.style.setProperty('--pt', `${pad.t}px`);
  stage.style.setProperty('--pb', `${pad.b}px`);

  if (game) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    game.scale.resize(Math.round(w * dpr), Math.round(h * dpr));
  }
  hud.setRotated(rotated);
}

// ───────────────────────── интерфейс ─────────────────────────

const hud = new Hud({
  cast(slot: AbilitySlot, aim?: Aim) {
    if (isPaused()) return;
    const a = world.hero.abilities[slot];
    // Нажатие на неизученную способность тратит очко уровня — так быстрее, чем целиться в «+».
    if (a.level === 0) {
      if (world.levelAbility(slot)) audio.play('tap');
      else audio.play('deny');
      return;
    }
    if (!world.cast(slot, aim)) audio.play('deny');
  },
  level(slot: AbilitySlot) {
    if (!started || over) return;
    if (world.levelAbility(slot)) {
      audio.play('tap');
      haptic('light');
    }
  },
  start() {
    started = true;
    hud.showStart(false);
    audio.play('round');
  },
  restart() {
    newRun();
  },
  pause(on: boolean) {
    if (!started || over || world.pendingTalent) return;
    pausedByUser = on;
    hud.showPause(on, world);
  },
  talent(id: string) {
    world.chooseTalent(id);
    hud.showTalent(null);
    audio.play('level');
  },
  toggleSound() {
    return audio.toggleMute();
  },
  toLocal,
  unlockAudio() {
    audio.unlock();
  },
});
hud.setSoundIcon(audio.muted);

function bestTime(): number {
  try {
    return Number(localStorage.getItem('kt.best') ?? 0) || 0;
  } catch {
    return 0;
  }
}

function wireWorld(w: World): void {
  w.events.on('round', ({ index, def }) => {
    hud.banner(def.name, def.hint, 2600, def.captain ? 'danger' : 'normal');
    if (index === 0) return;
  });
  w.events.on('roundEnd', ({ index }) => {
    if (w.stats.captainKilled && index === 3) hud.banner('Капитан повержен', 'Прототип пройден. Дальше — бесконечный штурм', 3600, 'gold');
    else hud.toast('Раунд пройден · +30% здоровья', 2200);
  });
  w.events.on('squad', ({ label }) => hud.toast(label, 1800));
  w.events.on('levelUp', ({ level }) => {
    hud.toast(`Уровень ${level}`, 1400);
    if (level === w.hero.def.ultLevels[0]) hud.banner('Ульта открыта', 'Красное безумие: нажми «+» на большой кнопке', 2800, 'gold');
  });
  w.events.on('talent', ({ options }) => hud.showTalent(options));
  w.events.on('gameOver', ({ time }) => {
    over = true;
    const prev = bestTime();
    const record = time > prev;
    if (record) {
      try {
        localStorage.setItem('kt.best', String(time));
      } catch {
        /* рекорд просто не сохранится */
      }
    }
    // Даём секунду посмотреть на гибель, потом показываем итог.
    window.setTimeout(() => hud.showOver(w, Math.max(prev, time), record), 1100);
  });
}

function newRun(): void {
  world = new World(newSeed());
  over = false;
  pausedByUser = false;
  started = true;
  wireWorld(world);
  hud.resetForRun();
  hud.showPause(false);
  hud.showOver(null, 0, false);
  hud.showTalent(null);
  hud.showStart(false);
  const scene = game?.scene.getScene('game') as GameScene | undefined;
  scene?.bind(world);
}

// ───────────────────────── запуск ─────────────────────────

const bridge: SceneBridge = {
  world: () => world,
  input: () => hud.move,
  aim: () => hud.aim,
  paused: isPaused,
  audio,
  onFrame: () => hud.update(world, performance.now()),
};

wireWorld(world);
layout();

game = new Phaser.Game({
  type: Phaser.WEBGL,
  parent: 'game',
  backgroundColor: '#0d0b0a',
  width: 1280,
  height: 640,
  scale: { mode: Phaser.Scale.NONE, autoCenter: Phaser.Scale.NO_CENTER },
  render: { antialias: true, powerPreference: 'high-performance' },
  input: { keyboard: false, mouse: false, touch: false },
  audio: { noAudio: true },
  banner: false,
});
game.scene.add('game', GameScene, true, { bridge });
layout();

window.addEventListener('resize', layout);
window.addEventListener('orientationchange', () => window.setTimeout(layout, 150));
document.addEventListener('visibilitychange', () => {
  // Свернули Telegram — ставим паузу, чтобы герой не погиб без игрока.
  if (document.hidden && started && !over && !world.pendingTalent) {
    pausedByUser = true;
    hud.showPause(true, world);
  }
});

void loadTelegram(layout).then(layout);

// Для проверки из консоли и автотестов.
(window as unknown as Record<string, unknown>).__kt = {
  get world() {
    return world;
  },
  hud,
  newRun,
  get game() {
    return game;
  },
};
