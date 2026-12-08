import * as Phaser from 'phaser';
import type { AbilitySlot, HeroId } from './data/heroes';
import type { PassiveId } from './data/passives';
import { PASSIVES } from './data/passives';
import { roundDef } from './data/rounds';
import { AudioKit } from './platform/audio';
import { haptic, loadTelegram, safeInsets } from './platform/telegram';
import { World, type Aim } from './sim/World';
import { Hud } from './ui/hud';
import './ui/hud.css';
import { loadArt } from './view/art';
import { GameScene, type SceneBridge } from './view/GameScene';

/**
 * «Клятва Терры», Этап 1: выбор героя, первая пассивка, бой, лагерь с лавками.
 * Здесь только сборка частей: мир (правила), сцена (картинка), интерфейс (HTML), Telegram.
 */

type Screen = 'heroes' | 'passive' | 'fight' | 'camp' | 'over';

const stage = document.getElementById('stage') as HTMLElement;
const audio = new AudioKit();

let heroId: HeroId = 'loken';
let world = new World(newSeed(), heroId);
let screen: Screen = 'heroes';
let pausedByUser = false;
let rotated = false;
let campTimer = 0;

function newSeed(): number {
  return (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0;
}

function isPaused(): boolean {
  return screen !== 'fight' || pausedByUser || world.pendingTalent !== null || document.hidden;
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

function scene(): GameScene | undefined {
  return game?.scene.getScene('game') as GameScene | undefined;
}

function hideAll(): void {
  window.clearTimeout(campTimer);
  pausedByUser = false;
  hud.showHeroes(false);
  hud.showPassivePick(null);
  hud.showCamp(null);
  hud.showPause(false);
  hud.showOver(null, 0, false);
  hud.showTalent(null);
}

/** Герой выбран: создаём забег и показываем три пассивки на выбор. */
function pickHero(id: HeroId): void {
  heroId = id;
  world = new World(newSeed(), id);
  wireWorld(world);
  scene()?.bind(world);
  hideAll();
  hud.resetForRun(world);
  hud.showPassivePick(world);
  screen = 'passive';
  audio.play('tap');
}

function pickPassive(id: PassiveId): void {
  if (!world.choosePassive(id)) return;
  hud.showPassivePick(null);
  screen = 'fight';
  hud.banner(PASSIVES[id].name, 'Первая пассивка выбрана', 2200, 'gold');
  audio.play('round');
  haptic('medium');
}

function toHeroes(): void {
  hideAll();
  screen = 'heroes';
  hud.showHeroes(true);
}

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
    if (screen !== 'fight') return;
    if (world.levelAbility(slot)) {
      audio.play('tap');
      haptic('light');
    }
  },
  pickHero,
  pickPassive,
  toHeroes,
  restart() {
    pickHero(heroId);
  },
  leaveCamp() {
    world.leaveCamp();
    hud.showCamp(null);
    screen = 'fight';
    audio.play('round');
  },
  pause(on: boolean) {
    if (screen !== 'fight' || world.pendingTalent) return;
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
  sfx(name) {
    audio.play(name);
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
    const still = index === 0 && w.hero.def.shotSpeed ? '. Стой на месте, чтобы стрелять' : '';
    hud.banner(def.name, def.hint + still, 2600, def.captain ? 'danger' : 'normal');
  });
  w.events.on('roundEnd', ({ index, reward }) => {
    if (roundDef(index).captain) hud.banner('Капитан повержен', `+${reward} реквизиций. Дальше — штурмы`, 2400, 'gold');
    else hud.toast(`Раунд пройден · +${reward} реквизиций`, 1800);
  });
  w.events.on('camp', () => {
    // Даём секунду посмотреть, как падают последние враги, потом открываем лагерь.
    campTimer = window.setTimeout(() => {
      if (w !== world || screen !== 'fight') return;
      pausedByUser = false;
      hud.showPause(false);
      screen = 'camp';
      hud.showCamp(w);
    }, 1100);
  });
  w.events.on('squad', ({ label }) => hud.toast(label, 1800));
  w.events.on('levelUp', ({ level }) => {
    hud.toast(`Уровень ${level}`, 1400);
    if (level === w.hero.def.ultLevels[0]) hud.banner('Ульта открыта', `${w.hero.def.abilities.r.name}: нажми «+» на большой кнопке`, 2800, 'gold');
  });
  w.events.on('talent', ({ options }) => hud.showTalent(options));
  w.events.on('revive', ({ lives }) => {
    hud.banner('Апотекарий поднял героя', lives > 1 ? `Жизней осталось: ${lives}` : 'Это последняя жизнь', 2200, 'gold');
    haptic('heavy');
  });
  w.events.on('prisonerSpawn', () => hud.toast('Пленник! Постой рядом, чтобы освободить', 2200));
  w.events.on('prisonerFreed', () => hud.toast('Пленник освобождён · награда в лагере', 1800));
  w.events.on('prisonerLost', () => hud.toast('Пленника не спасли', 1500));
  w.events.on('captainEncore', ({ enemy }) => hud.banner('Победа?..', `${enemy.def.name} встаёт снова`, 2400, 'danger'));
  w.events.on('pact', ({ id, won }) => {
    if (id === 'dice') hud.toast(won ? 'Кости легли удачно: +300' : 'Кости подвели: −150', 1800);
    else hud.toast('Сделка заключена', 1400);
  });
  w.events.on('gameOver', ({ time }) => {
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
    window.setTimeout(() => {
      if (w !== world) return;
      screen = 'over';
      hud.showPause(false);
      hud.showOver(w, Math.max(prev, time), record);
    }, 1100);
  });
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
hud.resetForRun(world);
layout();

// Для проверки картинки в тестовом браузере: ?mt=1 рисует каждую текстуру отдельно.
const maxTextures = Number(new URLSearchParams(location.search).get('mt')) || -1;

void loadArt().then((art) => {
  game = new Phaser.Game({
    type: Phaser.WEBGL,
    parent: 'game',
    backgroundColor: '#0d0b0a',
    width: 1280,
    height: 640,
    scale: { mode: Phaser.Scale.NONE, autoCenter: Phaser.Scale.NO_CENTER },
    render: { antialias: true, powerPreference: 'high-performance', maxTextures },
    input: { keyboard: false, mouse: false, touch: false },
    audio: { noAudio: true },
    banner: false,
  });
  game.scene.add('game', GameScene, true, { bridge, art });
  layout();
});

window.addEventListener('resize', layout);
window.addEventListener('orientationchange', () => window.setTimeout(layout, 150));
document.addEventListener('visibilitychange', () => {
  // Свернули Telegram — ставим паузу, чтобы герой не погиб без игрока.
  if (document.hidden && screen === 'fight' && !world.pendingTalent && world.phase !== 'camp') {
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
  get screen() {
    return screen;
  },
  hud,
  pickHero,
  pickPassive,
  get game() {
    return game;
  },
};
