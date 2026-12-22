import { loadSprites, iconUrl } from './sprites.js';
import * as rd from './render.js';
import * as ui from './ui.js';
import * as R from './run.js';
import * as save from './save.js';
import { makeMap, reachable } from './map.js';
import { createWorld, step } from './world.js';
import { input, initInput, resetInput } from './input.js';
import { ALTARS } from './data.js';
import { hash } from './rng.js';
import { initTelegram, haptic, guardClose } from './telegram.js';
import { sfx, unlock, setMuted, suspend } from './audio.js';

const STEP = 1 / 60;
const $ = (id) => document.getElementById(id);

let run = null, meta = save.loadLocalMeta(), ready = false;
let mode = 'title'; // title | map | room | sheet
let map = null, sel = null, world = null, room = null, offer = null, stock = null;
let paused = false, freeze = 0, slow = 0, acc = 0, dashWish = 0, endT = 0, lesson = 0;

// ---------- экраны ----------
function goTitle() {
  mode = 'title';
  world = null;
  pauseButton(false);
  ui.hint('');
  guardClose(false);
  ui.title({ run, meta, ready });
}

function startRun() {
  run = R.newRun(hash(Date.now(), Math.floor(Math.random() * 2 ** 31)));
  meta.runs++;
  save.saveMeta(meta);
  goMap();
}

function resume() {
  if (run.phase === 'node') enterNode();
  else if (run.phase === 'gift') { loadMap(); openRoom(); world.state = 'clear'; showGifts(0); }
  else goMap();
}

const loadMap = () => { map = makeMap(run.seed); };
const typeAt = () => map[run.at.row][run.at.col].type;
const isOpen = (r, c) => r === (run.at ? run.at.row + 1 : 0) && reachable(map, run.at).includes(c);

function goMap() {
  loadMap();
  run.phase = 'map';
  save.saveRun(run);
  mode = 'map';
  world = null;
  sel = null;
  pauseButton(false);
  ui.hint('');
  guardClose(true);
  showMap();
}
const showMap = () => ui.map({ run, map, sel, open: isOpen, pos: rd.mapPos() });

function enterNode() {
  loadMap();
  run.phase = 'node';
  save.saveRun(run);
  guardClose(true);
  const type = typeAt();
  if (['fight', 'elite', 'boss'].includes(type)) { openRoom(); ui.hide(); return; }
  mode = 'sheet';
  if (type === 'shop') { stock = R.shopStock(run); ui.shop({ run, stock }); }
  else if (type === 'rest') ui.rest({ run });
  else ui.altar({ run, deal: altarHere(), able: altarAble });
}

const altarHere = () => ALTARS[hash(run.seed, run.at.row, run.at.col, 41) % ALTARS.length];
/** Пробуем сделку на копии: недоступную кнопку сразу гасим. */
const altarAble = (id) => id === 'leave' || R.altarDeal(structuredClone(run), id) !== null;

function openRoom() {
  mode = 'room';
  paused = false;
  acc = freeze = slow = dashWish = endT = 0;
  resetInput();
  rd.resetFx();
  world = createWorld(run, { type: typeAt(), ...run.at });
  room = rd.buildRoom(world);
  pauseButton(true);
  lesson = meta.taught ? 3 : 0;
}

function roomDone() {
  const type = typeAt();
  pauseButton(false);
  ui.hint('');
  if (type === 'boss') {
    meta.wins++;
    meta.best = 10;
    finish();
    haptic('success');
    ui.victory({ run });
    run = null;
    return;
  }
  run.phase = 'gift';
  const got = R.reward(run, type);
  save.saveRun(run);
  showGifts(got);
}

function showGifts(got) {
  pauseButton(false);
  offer = R.offer(run, typeAt());
  if (!offer.length) { goMap(); return; }
  ui.gifts({ run, offer, got });
}

function finish() {
  meta.best = Math.max(meta.best, run.at.row + 1);
  save.saveMeta(meta);
  save.clearRun();
  guardClose(false);
}

function pauseButton(on) { $('pause').hidden = !on; }

function setPause(on) {
  if (mode !== 'room' || !world || world.state === 'dead' || world.state === 'clear' || paused === on) return;
  paused = on;
  resetInput();
  pauseButton(!on);
  if (on) ui.pause({ run, meta }); else ui.hide();
}

// ---------- кнопки ----------
const ACTS = {
  continue: resume,
  fresh: () => ui.title({ run, meta, ready, sure: true }),
  new: startRun,
  home: () => { if (paused) run = save.loadLocalRun() ?? run; paused = false; goTitle(); },
  mute() {
    meta.muted = !meta.muted;
    setMuted(meta.muted);
    save.saveMeta(meta);
    if (paused) ui.pause({ run, meta }); else ui.title({ run, meta, ready });
  },
  node(v) { const [row, col] = v.split(',').map(Number); sel = { row, col }; showMap(); },
  enter() { run.at = sel; run.path.push(sel.col); run.bought = []; enterNode(); },
  gift(v) { R.takeGift(run, offer[v]); sfx('pick'); goMap(); },
  skip: goMap,
  done: goMap,
  buy(v) {
    const s = stock[v];
    if (run.bought.includes(+v) || run.teeth < s.cost) return;
    run.teeth -= s.cost;
    run.bought.push(+v);
    if (s.id === 'fire') R.heal(run, 2); else R.takeGift(run, { id: s.id, price: 0 });
    save.saveRun(run);
    sfx('pick');
    ui.shop({ run, stock });
  },
  altar(v) {
    const { name } = altarHere(), text = R.altarDeal(run, v);
    if (!text) { goMap(); return; }
    run.phase = 'map'; // сделка состоялась: перезапуск игры её не повторит
    save.saveRun(run);
    sfx('pick');
    ui.note({ run, title: name, text });
  },
  rest(v) { if (v === 'heal') R.heal(run, 3); else R.addCandle(run); sfx('heal'); goMap(); },
  resume: () => setPause(false),
  sure: () => ui.pause({ run, meta, sure: true }),
  abandon() { finish(); run = null; paused = false; goTitle(); },
};

// ---------- события боя ----------
const BUZZ = { hurt: 'error', nova: 'medium', dash: 'light', bossdead: 'heavy', slam: 'light' };
function react(ev) {
  rd.fx(room, ev);
  sfx(ev.t);
  if (BUZZ[ev.t]) haptic(BUZZ[ev.t]);
  if (ev.t === 'hurt') freeze = 0.09;
  if (ev.t === 'clear' || ev.t === 'bossdead') slow = 0.7;
  if (ev.t === 'dash') { dashWish = 0; if (lesson === 1) lesson = 2; }
  if (ev.t === 'nova' && lesson === 2) { lesson = 3; meta.taught = true; save.saveMeta(meta); }
  if (ev.t === 'dead') { meta.taught = meta.taught || lesson >= 1; pauseButton(false); finish(); }
}

const LESSONS = [
  'Веди пальцем по экрану, чтобы идти. Иглы летят сами.',
  'Жми на тень справа или вторым пальцем: рывок спасает от удара.',
  'Собирай капли. Полная чаша крови бьёт всех вокруг.',
  '',
];

function tickRoom(dt) {
  if (world.state === 'dead') { if ((endT += dt) > 1.5 && run) { ui.death({ run, killer: world.killer }); run = null; } return; }
  if (world.state === 'clear' || paused) return;
  if (freeze > 0) { freeze -= dt; return; }
  if (slow > 0) { slow -= dt; dt *= 0.35; }
  if (input.dash) { dashWish = 0.16; input.dash = false; }
  if (lesson === 0 && world.hero.step > 45) lesson = 1;
  ui.hint(LESSONS[lesson]);
  acc = Math.min(acc + dt, 0.1);
  while (acc >= STEP) {
    acc -= STEP;
    dashWish -= STEP;
    step(world, { x: input.x, y: input.y, dash: dashWish > 0 }, STEP);
    for (const ev of world.events) react(ev);
    world.events.length = 0;
    if (world.state === 'clear') { roomDone(); return; }
    if (world.state === 'dead') { ui.hint(''); return; }
  }
}

// ---------- цикл ----------
let last = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (ts - last) / 1000), t = ts / 1000;
  last = ts;
  if (mode === 'title') rd.drawTitle(t);
  else if (mode === 'room') { tickRoom(dt); if (world) rd.drawWorld(world, room, input, paused ? 0 : dt, t); }
  else if (mode === 'sheet') rd.drawPlace(typeAt(), t);
  else rd.drawMap({ run, map, sel, open: isOpen }, t);
}

function fit() {
  const vh = window.innerHeight, vw = Math.min(window.innerWidth, Math.round(vh * 0.62)), pad = getComputedStyle($('probe'));
  $('stage').style.width = `${vw}px`;
  $('stage').style.height = `${vh}px`;
  rd.resize(vw, vh, devicePixelRatio || 1, parseFloat(pad.paddingTop) || 0, parseFloat(pad.paddingBottom) || 0);
  ui.makeFrame();
  document.documentElement.style.setProperty('--top', rd.view.top);
  document.documentElement.style.setProperty('--bottom', rd.view.bottom);
  if (mode === 'map') showMap();
}

async function boot() {
  loadSprites();
  rd.initView($('game'));
  ui.initUi((act, v) => { unlock(); if (act !== 'gift') sfx('tap'); ACTS[act](v); });
  initInput($('game'), () => setPause(!paused));
  $('pause').style.backgroundImage = `url(${iconUrl('pause')})`;
  $('pause').addEventListener('click', () => setPause(true));
  addEventListener('resize', fit);
  addEventListener('pointerdown', unlock, { capture: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { setPause(true); suspend(); } else unlock(); });
  fit();
  await document.fonts.load('8px Tiny5', 'Ая1').catch(() => {});
  setMuted(meta.muted);
  run = save.loadLocalRun();
  goTitle();
  requestAnimationFrame((ts) => { last = ts; frame(ts); });

  await initTelegram({ onPause: () => setPause(true), onResize: fit });
  // облако Telegram может знать более свежий забег с другого устройства
  const [cloudRun, cloudMeta] = await Promise.all([save.loadRun(), save.loadMeta()]);
  ready = true;
  if (mode !== 'title') return;
  run = cloudRun;
  meta = cloudMeta;
  setMuted(meta.muted);
  goTitle();
}
boot();
