/**
 * Связь с Telegram Mini App. Вне Telegram (обычный браузер, предпросмотр) всё тихо отключается.
 * Токен бота игре не нужен и сюда не попадает.
 */

interface Insets { top: number; bottom: number; left: number; right: number }

interface TgWebApp {
  ready(): void;
  expand(): void;
  version?: string;
  platform?: string;
  isVersionAtLeast?(v: string): boolean;
  requestFullscreen?(): void;
  lockOrientation?(): void;
  disableVerticalSwipes?(): void;
  enableClosingConfirmation?(): void;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  safeAreaInset?: Insets;
  contentSafeAreaInset?: Insets;
  onEvent?(name: string, fn: () => void): void;
  HapticFeedback?: {
    impactOccurred(style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'): void;
    notificationOccurred(type: 'error' | 'success' | 'warning'): void;
  };
}

function tg(): TgWebApp | null {
  const w = window as unknown as { Telegram?: { WebApp?: TgWebApp } };
  const app = w.Telegram?.WebApp;
  // Скрипт Telegram грузится и в обычном браузере; настоящий запуск узнаём по platform.
  if (!app || !app.platform || app.platform === 'unknown') return null;
  return app;
}

function safe(fn: () => void): void {
  try {
    fn();
  } catch {
    /* старые клиенты Telegram не знают новых методов */
  }
}

export function loadTelegram(onChange: () => void): Promise<void> {
  return new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-web-app.js';
    s.async = true;
    const done = (): void => {
      const app = tg();
      if (app) {
        safe(() => app.ready());
        safe(() => app.expand());
        safe(() => app.setHeaderColor?.('#0d0b0a'));
        safe(() => app.setBackgroundColor?.('#0d0b0a'));
        safe(() => app.disableVerticalSwipes?.());
        safe(() => app.enableClosingConfirmation?.());
        if (app.isVersionAtLeast?.('8.0')) {
          safe(() => app.requestFullscreen?.());
          // Запираем текущий поворот: дальше экран не будет прыгать посреди боя.
          safe(() => app.lockOrientation?.());
        }
        for (const ev of ['safeAreaChanged', 'contentSafeAreaChanged', 'fullscreenChanged', 'viewportChanged']) {
          safe(() => app.onEvent?.(ev, onChange));
        }
      }
      resolve();
    };
    s.onload = done;
    s.onerror = () => resolve();
    // Если Telegram недоступен, игра не должна ждать вечно.
    setTimeout(resolve, 2500);
    document.head.appendChild(s);
  });
}

export function inTelegram(): boolean {
  return tg() !== null;
}

/** Отступы от краёв экрана: вырез, полоска «домой», кнопки Telegram в полноэкранном режиме. */
export function safeInsets(): Insets {
  const out: Insets = { top: 0, bottom: 0, left: 0, right: 0 };
  const probe = document.getElementById('safe-probe');
  if (probe) {
    const cs = getComputedStyle(probe);
    out.top = parseFloat(cs.paddingTop) || 0;
    out.bottom = parseFloat(cs.paddingBottom) || 0;
    out.left = parseFloat(cs.paddingLeft) || 0;
    out.right = parseFloat(cs.paddingRight) || 0;
  }
  const app = tg();
  if (app) {
    const a = app.safeAreaInset;
    const b = app.contentSafeAreaInset;
    out.top = Math.max(out.top, (a?.top ?? 0) + (b?.top ?? 0));
    out.bottom = Math.max(out.bottom, (a?.bottom ?? 0) + (b?.bottom ?? 0));
    out.left = Math.max(out.left, (a?.left ?? 0) + (b?.left ?? 0));
    out.right = Math.max(out.right, (a?.right ?? 0) + (b?.right ?? 0));
  }
  return out;
}

let lastBuzz = 0;

export function haptic(style: 'light' | 'medium' | 'heavy'): void {
  const now = performance.now();
  if (now - lastBuzz < 70) return;
  lastBuzz = now;
  const app = tg();
  if (app?.HapticFeedback) {
    safe(() => app.HapticFeedback!.impactOccurred(style));
    return;
  }
  if (navigator.vibrate) {
    try {
      navigator.vibrate(style === 'heavy' ? 28 : style === 'medium' ? 16 : 8);
    } catch {
      /* не все браузеры разрешают */
    }
  }
}
