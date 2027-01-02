import { Game, STEP } from './sim/game.js';
import { createShip } from './sim/ship.js';
import { initBody } from './sim/physics.js';
import { View } from './render/view.js';
import { Overlay } from './ui/overlay.js';
import { Hud } from './ui/hud.js';
import { SeaChart } from './ui/chart.js';
import { UI } from './ui/screens.js';
import { MapArt } from './ui/mapdraw.js';
import { Audio } from './audio/audio.js';
import { Saves } from './ui/saves.js';
import { $, store } from './ui/dom.js';

const SAVE = 'porokh-save-v1', OPTS = 'porokh-opts-v1', LIVE = 'porokh-live';
// Отметка «идёт игра» живёт, пока открыта вкладка: по ней после перезагрузки страницы понятно, что игрока надо вернуть в море
const session = { get() { try { return sessionStorage.getItem(LIVE); } catch { return null; } }, set(v) { try { if (v == null) sessionStorage.removeItem(LIVE); else sessionStorage.setItem(LIVE, v); } catch { /* вкладка без хранилища */ } } };
const fail = (e) => { console.error(e); const b = $('#boot'); if (!b) return; b.classList.remove('off'); $('#bootmsg').textContent = `Не удалось запустить: ${e.message || e}. Нужен браузер с WebGL 2.`; };

try { boot(); } catch (e) { fail(e); }

function boot() {
  const mobile = matchMedia('(pointer: coarse)').matches;
  const opts = { sound: 1, music: 0.5, quality: mobile ? 1 : 2, shake: 1, ...JSON.parse(store.get(OPTS, '{}') || '{}') };
  const game = new Game(), view = new View($('#c'), game, { quality: opts.quality }), overlay = new Overlay($('#ov'), view, game), audio = new Audio(game), art = new MapArt(game.world);
  const ui = new UI({ game, view, overlay, audio, root: $('#screens'), toasts: $('#toasts'), art }), saves = new Saves({ key: SAVE });
  let demo = true; ui.demo = true;
  ui.opts = opts; ui.saves = saves;
  ui.applyOpts = (k) => { store.set(OPTS, JSON.stringify(opts)); audio.volume(opts.sound, opts.music); view.noShake = !opts.shake; if (k === 'quality') ui.toast('Графика сменится после перезапуска'); };
  // Сохраняемся только на карте: бой либо выигран, либо его не было
  // urgent — важная веха (порт, конец боя, уход со страницы): копия в облако уходит без долгой паузы
  ui.save = (urgent) => { if (!game.ready || demo || ui.noSave || game.mode !== 'map' || game.defeatT > 0) return; saves.write(game.save(), urgent === true); };
  const hud = new Hud($('#hud'), ui), chart = new SeaChart($('#chart'), $('#maphud'), ui); ui.hud = hud; ui.chart = chart;
  ui.applyOpts();
  game.on('autosave', () => ui.save(true));

  // Карта или бой: что показываем и чем управляем
  let mode = null, idle = 0, last = performance.now(), saveT = 25;
  const setMode = () => {
    const m = demo ? 'demo' : game.mode; if (m === mode) return; mode = m;
    const b = document.body.classList; b.toggle('mode-map', m === 'map'); b.toggle('mode-battle', m !== 'map');
    $('#hud').hidden = m !== 'battle'; $('#maphud').hidden = m !== 'map'; overlay.hidden = m !== 'battle'; overlay.clear();
    if (m === 'battle') { view.snap = true; hud.home(); hud.refresh(); } else if (m === 'map') { chart.center(); chart.slow(); }
    ui.drawTut(game.quests.tut); idle = 1;
  };

  // За титульным экраном живёт тихая демонстрация: фрегат ходит кругами на учебном полигоне
  game.newGame({ nation: 'england' }); game.quests.tut = null;
  { const f = createShip('frigate', { nation: 'england', role: 'player', name: 'Заря', guns: { kind: 'cannon', cal: 18 }, sailColor: 'white', capFx: game.captainFxRaw }), w = game.player; game.addToSquad(f); initBody(f, w.x + 40, w.z + 60, w.yaw); game.takeHelm(game.squad.indexOf(f), true); game.squadHold = true; game.setSails(0.67); view.snap = true; }
  const start = (f) => {
    demo = false; ui.demo = false; ui.q = [];
    try { f(); } catch (e) { console.error(e); saves.drop(); ui.toast('Сохранение повреждено, начинаем заново', 'bad'); game.newGame({}); }
    setMode(); audio.unlock(); saves.play(); ui.save(true); beat();
  };
  // Страница перезагрузилась посреди плавания (вышло обновление игры, игрок потянул «обновить»): возвращаем в море без титула
  let leaving = false;
  const beat = () => { if (!demo && !leaving && !document.hidden) session.set(`${Date.now()}|${game.mode}`); };
  const was = (session.get() || '').split('|'); session.set(null);
  let resumeBy = Date.now() - (+was[0] || 0) < 8000 ? performance.now() + 6000 : 0;
  const resume = () => {
    if (!demo || !saves.json) return;
    resumeBy = 0; ui.closeAll(); start(() => game.load(saves.json));
    ui.toast(was[1] === 'battle' ? 'Страница обновилась посреди боя. Вы снова на карте' : 'Страница обновилась, плавание продолжается', 'good');
  };
  ui.toMenu = () => { leaving = true; session.set(null); location.reload(); };
  setInterval(beat, 2000);
  ui.title({ onContinue: () => start(() => game.load(saves.json)), onNew: (o) => start(() => game.newGame(o)) });
  if (resumeBy) resume();
  setTimeout(() => $('#boot').classList.add('off'), 60); setTimeout(() => $('#boot').remove(), 700);

  // Облако: копия сохранения в личном хранилище просмотрщика. Нет его — игра живёт в браузере, как раньше
  saves.onStatus = () => ui.savesChanged();
  // Сохранение могло приехать из облака чуть позже страницы: если игрока ждёт прерванное плавание, продолжаем его
  saves.onChange = () => { ui.savesChanged(); if (resumeBy && performance.now() < resumeBy && ui.stack.length === 1) resume(); };
  let asking = false;
  const askCloud = () => {
    const r = saves.remote; if (!r || asking || (!demo && (game.mode !== 'map' || game.defeatT > 0))) return;
    const top = ui.stack[ui.stack.length - 1]; if (top && top.modal) return;
    asking = true;
    ui.cloudAsk({ remote: r, local: demo ? saves.info : { name: game.profile.name, day: game.day },
      onKeep: () => saves.keep(),
      onTake: () => {
        const cur = saves.remote; if (!cur) return;
        if (demo) { saves.take(); return; }
        // Идёт игра: сперва убеждаемся, что облачная загружается, и только потом расстаёмся со здешней
        const back = game.save(); ui.closeAll();
        try { game.load(cur.json); } catch (e) { console.error(e); game.load(back); saves.keep(); ui.toast('Облачная игра не читается. Остаёмся на здешней', 'bad'); return; }
        saves.take(); setMode(); chart.center(); ui.toast('Загружена облачная игра', 'good');
      } }).onClose = () => { asking = false; };
  };
  // Просмотрщик может объявиться чуть позже страницы: ждём его недолго
  const link = (n) => { if (window.claude) saves.connect(window.claude); else if (n > 0) setTimeout(() => link(n - 1), 400); };
  link(8);
  // Просмотрщик перезагружает страницу при каждом обновлении игры. Передаём ему сохранение и после перезагрузки возвращаемся туда же
  const hot = window.claude && window.claude.hot;
  if (hot && typeof hot.snapshot === 'function' && typeof hot.ready === 'function') {
    try {
      hot.snapshot(() => { ui.save(true); const j = saves.json; return { playing: !demo, t: saves.t, save: j && j.length < 200000 ? j : null }; });
      // Просмотрщик не покажет страницу, пока этот ответ не вернётся, поэтому ни ждать, ни падать здесь нельзя
      hot.ready((d) => {
        try {
          if (!d || typeof d !== 'object') return;
          if (typeof d.save === 'string') saves.offer(d.save, +d.t || 0);
          if (d.playing) resume();
        } catch (e) { console.error(e); }
      });
    } catch (e) { console.warn(e); }
  }

  const loop = (now) => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.25, (now - last) / 1000); last = now;
    if (document.hidden) return;
    setMode();
    const paused = ui.paused && !demo;
    // Под экранами мир стоит: перерисовываем редко и бережём батарею
    if (paused && (idle += dt) < 0.25) { ui.pump(); askCloud(); return; } idle = 0;
    if (demo && game.player) game.steer(game.player.heading + dt * 0.07);
    const alpha = paused ? 1 : game.update(dt);
    setMode(); // бой мог начаться или кончиться прямо в этом шаге
    if (demo || game.mode === 'battle') {
      // Смена разрешения очищает холст, поэтому только до отрисовки
      if (!paused) view.adapt(dt);
      view.render(paused ? 0 : dt, alpha, paused ? 0 : Math.min(dt, 0.1));
      if (!paused) { overlay.render(dt, alpha); if (!demo) hud.frame(dt); }
    } else chart.frame(paused ? 0 : dt);
    if (!demo) ui.pump();
    askCloud();
    audio.frame(dt);
    if (!demo && (saveT -= dt) <= 0) { saveT = 20; ui.save(); }
  };
  requestAnimationFrame(loop);

  const resize = () => { view.resize(); overlay.resize(); chart.resize(); hud.home(); idle = 1; };
  addEventListener('resize', resize); addEventListener('orientationchange', () => setTimeout(resize, 250));
  const away = () => { ui.save(true); saves.flush(); };
  addEventListener('pagehide', away); document.addEventListener('visibilitychange', () => { if (document.hidden) { away(); audio.suspend(); } else { last = performance.now(); audio.resume(); } });
  for (const t of ['contextmenu', 'gesturestart', 'dblclick']) document.addEventListener(t, (e) => { if (!/INPUT|TEXTAREA/.test(e.target.tagName)) e.preventDefault(); }, { passive: false });
  document.addEventListener('touchmove', (e) => { if (!e.target.closest('.body,.tabs,.chips,.modal,#title,input')) e.preventDefault(); }, { passive: false });
  // Крючок для автотестов и отладки из консоли
  window.__game = { game, view, ui, hud, chart, overlay, audio, saves, STEP };
}
