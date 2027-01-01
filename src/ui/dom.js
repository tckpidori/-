export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const num = (n) => Math.round(n).toLocaleString('ru-RU');
export const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
// Русское склонение: plural(5, 'день', 'дня', 'дней')
export const plural = (n, a, b, c) => { const m = Math.abs(n) % 100, d = m % 10; return m > 10 && m < 20 ? c : d === 1 ? a : d > 1 && d < 5 ? b : c; };
export const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  get ok() { const k = 'porokh-probe'; if (!this.set(k, '1')) return false; this.del(k); return true; },
  del(k) { try { localStorage.removeItem(k); } catch { /* хранилище недоступно */ } },
};
export const vibrate = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch { /* нет вибрации */ } };
export const coins = (n) => plural(Math.round(n), 'монета', 'монеты', 'монет');
