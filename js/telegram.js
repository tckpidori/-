// Обёртка над Telegram Mini App. Вне Telegram всё тихо отключается, и игра работает в обычном браузере.
let app = null;
const has = (v) => !!app?.isVersionAtLeast?.(v);

const inside = () => {
  try {
    return /tgWebApp/.test(location.hash) || 'TelegramWebviewProxy' in window || !!sessionStorage.getItem('__telegram__initParams');
  } catch { return false; }
};

const within = (p, ms, fallback) => Promise.race([p, new Promise((ok) => setTimeout(ok, ms, fallback))]);

/** Ждёт SDK не дольше двух секунд: без сети игра всё равно должна открыться. */
export function initTelegram({ onPause, onResize }) {
  if (!inside()) return Promise.resolve(false);
  const loaded = new Promise((ok) => {
    const s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-web-app.js';
    s.onerror = () => ok(false);
    s.onload = () => {
      app = window.Telegram?.WebApp;
      if (!app) return ok(false);
      app.ready();
      app.expand();
      if (has('6.1')) { app.setHeaderColor('#0b0912'); app.setBackgroundColor('#0b0912'); }
      if (has('7.7')) app.disableVerticalSwipes(); // иначе движение джойстиком вниз сворачивает игру
      if (has('8.0') && /ios|android/.test(app.platform)) app.requestFullscreen();
      for (const e of ['viewportChanged', 'safeAreaChanged', 'contentSafeAreaChanged', 'fullscreenChanged']) app.onEvent(e, onResize);
      app.onEvent('deactivated', onPause);
      onResize();
      ok(true);
    };
    document.head.append(s);
  });
  return within(loaded, 2000, false);
}

export function guardClose(on) {
  if (has('6.2')) on ? app.enableClosingConfirmation() : app.disableClosingConfirmation();
}

export function haptic(kind) {
  if (has('6.1')) {
    if (kind === 'error' || kind === 'success') app.HapticFeedback.notificationOccurred(kind);
    else app.HapticFeedback.impactOccurred(kind);
  } else if (!app) navigator.vibrate?.(kind === 'error' ? 60 : kind === 'light' ? 8 : 20);
}

export function cloudGet(key) {
  if (!has('6.9')) return Promise.resolve(null);
  return within(new Promise((ok) => app.CloudStorage.getItem(key, (err, v) => ok(err ? null : v || null))), 2500, null);
}

export function cloudSet(key, value) {
  if (has('6.9')) app.CloudStorage.setItem(key, value, () => {});
}
