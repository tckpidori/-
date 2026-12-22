import { view, dashSpot } from './render.js';

const REACH = 20;
export const input = { x: 0, y: 0, dash: false, stick: null };
const keys = new Set();
let stickId = null;

const MOVE = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };

export function resetInput() {
  keys.clear();
  stickId = null;
  Object.assign(input, { x: 0, y: 0, dash: false, stick: null });
}

export function initInput(cv, onPause) {
  const at = (e) => { const b = cv.getBoundingClientRect(); return { x: (e.clientX - b.left) / view.px, y: (e.clientY - b.top) / view.px }; };

  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const p = at(e), d = dashSpot();
    // второй палец в любом месте — тоже рывок: целиться в кнопку в бою некогда
    if (stickId !== null || Math.hypot(p.x - d.x, p.y - d.y) < d.r + 5) { input.dash = true; return; }
    stickId = e.pointerId;
    try { cv.setPointerCapture(e.pointerId); } catch { /* палец уже поднят */ }
    input.stick = p;
  });
  cv.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickId) return;
    const p = at(e), s = input.stick;
    let dx = p.x - s.x, dy = p.y - s.y;
    const l = Math.hypot(dx, dy);
    if (l > REACH) { s.x = p.x - (dx / l) * REACH; s.y = p.y - (dy / l) * REACH; dx = (dx / l) * REACH; dy = (dy / l) * REACH; }
    const k = l < 3 ? 0 : 1 / REACH;
    input.x = dx * k;
    input.y = dy * k;
  });
  const up = (e) => { if (e.pointerId === stickId) { stickId = null; input.stick = null; input.x = input.y = 0; } };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('contextmenu', (e) => e.preventDefault());

  const sync = () => {
    let x = 0, y = 0;
    for (const k of keys) if (MOVE[k]) { x += MOVE[k][0]; y += MOVE[k][1]; }
    const l = Math.hypot(x, y) || 1;
    input.x = x / l;
    input.y = y / l;
  };
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' || e.code === 'KeyP') { onPause(); return; }
    if (e.repeat || document.activeElement?.tagName === 'BUTTON') return;
    if (e.code === 'Space' || e.code.startsWith('Shift')) { e.preventDefault(); input.dash = true; }
    if (MOVE[e.code]) { e.preventDefault(); keys.add(e.code); sync(); }
  });
  addEventListener('keyup', (e) => { if (keys.delete(e.code)) sync(); });
  addEventListener('blur', () => { if (keys.size) { keys.clear(); sync(); } });
}
