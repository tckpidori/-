import { Game, STEP } from './sim/game.js';
import { createShip } from './sim/ship.js';
import { initBody } from './sim/physics.js';
import { View } from './render/view.js';
import { Overlay } from './ui/overlay.js';
import { Hud } from './ui/hud.js';
import { UI } from './ui/screens.js';
import { MapArt } from './ui/mapdraw.js';
import { Audio } from './audio/audio.js';
import { $, store } from './ui/dom.js';

const SAVE = 'porokh-save-v1', OPTS = 'porokh-opts-v1';
const fail = (e) => { console.error(e); const b = $('#boot'); b.classList.remove('off'); $('#bootmsg').textContent = `Не удалось запустить: ${e.message || e}. Нужен браузер с WebGL 2.`; };

try { boot(); } catch (e) { fail(e); }

function boot() {
  const mobile = matchMedia('(pointer: coarse)').matches;
  const opts = { sound: 1, music: 0.5, quality: mobile ? 1 : 2, shake: 1, ...JSON.parse(store.get(OPTS, '{}') || '{}') };
  const game = new Game(), view = new View($('#c'), game, { quality: opts.quality }), overlay = new Overlay($('#ov'), view, game), audio = new Audio(game), art = new MapArt(game.world);
  const ui = new UI({ game, view, overlay, audio, root: $('#screens'), toasts: $('#toasts'), art });
  ui.opts = opts; ui.saveKey = SAVE;
  ui.applyOpts = (k) => { store.set(OPTS, JSON.stringify(opts)); audio.volume(opts.sound, opts.music); view.noShake = !opts.shake; if (k === 'quality') ui.toast('Графика сменится после перезапуска'); };
  ui.save = () => { if (!game.ready || demo || ui.noSave || game.defeatT > 0 || game.player.state !== 'ok') return; store.set(SAVE, game.save()); };
  const hud = new Hud($('#hud'), ui); ui.hud = hud;
  ui.applyOpts();

  // За титульным экраном живёт тихая демонстрация
  let demo = true;
  game.newGame({ nation: 'england' }); game.quests.tut = null; game.profile.story = 1; { const f = createShip('frigate', { nation: 'england', role: 'player', name: 'Заря', guns: { kind: 'cannon', cal: 18 }, sailColor: 'white', capFx: game.captainFxRaw }), w = game.player; f.squad = true; game.addToSquad(f); initBody(f, w.x + 60, w.z + 160, Math.PI * 0.72); game.takeHelm(1, true); game.squadHold = true; f.course = f.yaw; game.setSails(1); view.snap = true; } overlay.hidden = true; $('#hud').hidden = true;
  const start = (f) => { demo = false; try { f(); } catch (e) { console.error(e); store.del(SAVE); ui.toast('Сохранение повреждено, начинаем заново', 'bad'); game.newGame({}); } overlay.hidden = false; $('#hud').hidden = false; hud.refresh(); audio.unlock(); ui.save(); };
  const save = store.get(SAVE);
  ui.title({ hasSave: !!save, onContinue: () => start(() => game.load(save)), onNew: (o) => start(() => game.newGame(o)) });
  setTimeout(() => $('#boot').classList.add('off'), 60); setTimeout(() => $('#boot').remove(), 700);

  let last = performance.now(), saveT = 25, idle = 0;
  const loop = (now) => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.25, (now - last) / 1000); last = now;
    if (document.hidden) return;
    const paused = ui.paused && !demo;
    // Под экранами мир стоит: перерисовываем редко и бережём батарею
    if (paused && (idle += dt) < 0.25) return; idle = 0;
    const alpha = paused ? 1 : game.update(dt), sdt = paused ? 0 : Math.min(dt, 0.1) * game.warp;
    // Смена разрешения очищает холст, поэтому только до отрисовки
    if (!paused) view.adapt(dt);
    view.render(paused ? 0 : dt, alpha, sdt);
    if (!paused) { overlay.render(dt, alpha); if (!demo) hud.frame(dt); if (!demo) ui.pump(); audio.frame(dt); } else { audio.frame(dt); ui.pump(); }
    if (!demo && (saveT -= dt) <= 0) { saveT = 20; if (!game.inCombat) ui.save(); }
  };
  requestAnimationFrame(loop);

  const resize = () => { view.resize(); overlay.resize(); hud.home(); idle = 1; };
  addEventListener('resize', resize); addEventListener('orientationchange', () => setTimeout(resize, 250));
  addEventListener('pagehide', ui.save); document.addEventListener('visibilitychange', () => { if (document.hidden) { ui.save(); audio.suspend(); } else { last = performance.now(); audio.resume(); } });
  for (const t of ['contextmenu', 'gesturestart', 'dblclick']) document.addEventListener(t, (e) => { if (!/INPUT|TEXTAREA/.test(e.target.tagName)) e.preventDefault(); }, { passive: false });
  document.addEventListener('touchmove', (e) => { if (!e.target.closest('.body,.tabs,.chips,.modal,#title,input')) e.preventDefault(); }, { passive: false });
  // Крючок для автотестов и отладки из консоли
  window.__game = { game, view, ui, hud, overlay, audio, STEP };
}
