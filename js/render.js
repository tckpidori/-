import { SPR, PAL } from './sprites.js';
import { T, GW, GH, RW, RH } from './grid.js';
import { bonesAt } from './world.js';
import { rng, hash } from './rng.js';

const TAU = Math.PI * 2;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

export const view = { W: 180, H: 360, px: 2, top: 0, bottom: 0, cv: null, g: null };
let dark, dg;

export function initView(cv) {
  view.cv = cv;
  view.g = cv.getContext('2d', { alpha: false });
  dark = canvas(1, 1);
  dg = dark.getContext('2d');
}

/** Целый масштаб в физических пикселях экрана, иначе пиксели выходят разного размера. */
export function resize(cssW, cssH, dpr, top, bottom) {
  const k = Math.max(1, Math.round((cssW * dpr) / 184));
  view.W = Math.ceil((cssW * dpr) / k);
  view.H = Math.ceil((cssH * dpr) / k);
  view.px = k / dpr;
  view.top = Math.ceil(top / view.px);
  view.bottom = Math.ceil(bottom / view.px);
  view.cv.width = dark.width = view.W;
  view.cv.height = dark.height = view.H;
  view.cv.style.width = `${view.W * view.px}px`;
  view.cv.style.height = `${view.H * view.px}px`;
}

// ---------- свет ----------
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const masks = new Map();
function mask(r) {
  r = Math.max(4, Math.round(r / 3) * 3);
  if (masks.has(r)) return masks.get(r);
  const c = canvas(r * 2, r * 2), g = c.getContext('2d'), im = g.createImageData(r * 2, r * 2);
  for (let y = 0; y < r * 2; y++)
    for (let x = 0; x < r * 2; x++) {
      const d = Math.hypot(x - r + 0.5, y - r + 0.5) / r;
      if (d >= 1) continue;
      const v = Math.min(1, (1 - d) * 1.75) * 4;
      im.data[(y * r * 2 + x) * 4 + 3] = Math.min(4, Math.floor(v + (BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16)) * 63.75;
    }
  g.putImageData(im, 0, 0);
  masks.set(r, c);
  return c;
}

function light(x, y, r) {
  const m = mask(r);
  dg.drawImage(m, Math.round(x) - m.width / 2, Math.round(y) - m.height / 2);
}

function beginDark(alpha) {
  dg.globalCompositeOperation = 'source-over';
  dg.clearRect(0, 0, view.W, view.H);
  dg.fillStyle = `rgba(6,6,16,${alpha})`;
  dg.fillRect(0, 0, view.W, view.H);
  dg.globalCompositeOperation = 'destination-out';
}

const glowCache = new Map();
function glow(g, x, y, r, color, alpha) {
  const key = color + r;
  if (!glowCache.has(key)) {
    const c = canvas(r * 2, r * 2), q = c.getContext('2d');
    q.drawImage(mask(r), 0, 0, r * 2, r * 2);
    q.globalCompositeOperation = 'source-in';
    q.fillStyle = color;
    q.fillRect(0, 0, r * 2, r * 2);
    glowCache.set(key, c);
  }
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = alpha;
  g.drawImage(glowCache.get(key), Math.round(x - r), Math.round(y - r));
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

// ---------- мелочи ----------
const rect = (g, x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h); };

function flame(g, x, y, t, big = 1) {
  const f = Math.floor(t * 9 + x * 3) % 3;
  rect(g, x - 1, y - 2 * big, 2, 2 * big, PAL.y);
  rect(g, x - 1 + (f === 1 ? 1 : 0), y - 3 * big - (f === 2 ? 1 : 0), 1, big + 1, PAL.Y);
  if (f === 0) rect(g, x, y - 2 * big, 1, 1, PAL.Y);
}

function ringPx(g, x, y, r, color, gap = 0, from = 0) {
  const n = Math.ceil(r * 5);
  g.fillStyle = color;
  for (let i = 0; i < n; i++) {
    if (gap && i % (gap * 2) >= gap) continue;
    const a = from + (i / n) * TAU;
    g.fillRect(Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r * 0.82), 1, 1);
  }
}

function linePx(g, x0, y0, x1, y1, color, w = 1, skip = 0) {
  const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))) || 1;
  g.fillStyle = color;
  for (let i = 0; i <= n; i++) if (!skip || i % (skip * 2) < skip) g.fillRect(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), w, w);
}

const shadow = (g, x, y, r) => {
  g.fillStyle = 'rgba(5,5,12,.55)';
  g.fillRect(Math.round(x - r), Math.round(y), r * 2, 3);
  g.fillRect(Math.round(x - r + 1), Math.round(y - 1), r * 2 - 2, 5);
};

/** Спрайт ногами в точку; низ покачивается при ходьбе. */
function sprite(g, s, x, y, flip, step = 0, img = s.img) {
  const bob = Math.floor(step / 7) % 2, sway = step ? (Math.floor(step / 7) % 4 < 2 ? 0 : 1) : 0;
  const px = Math.round(x - s.w / 2), py = Math.round(y - s.h) - bob;
  g.save();
  if (flip) { g.translate(px + s.w, py); g.scale(-1, 1); } else g.translate(px, py);
  const legs = 4;
  g.drawImage(img, 0, 0, s.w, s.h - legs, 0, 0, s.w, s.h - legs);
  g.drawImage(img, 0, s.h - legs, s.w, legs, sway, s.h - legs, s.w, legs + bob);
  g.restore();
}

// ---------- стена из черепов и комната ----------
function skullWall(g, x0, y0, w, h, r) {
  rect(g, x0, y0, w, h, PAL.k);
  for (let row = 0; row * 7 < h; row++)
    for (let x = x0 - (row % 2 ? 4 : 0); x < x0 + w; x += 8) {
      const y = y0 + row * 7;
      g.drawImage(SPR.skull.img, x, y);
      const d = r();
      if (d < 0.75) rect(g, x, y, 8, 8, `rgba(12,14,24,${0.15 + d * 0.6})`);
    }
}

function buildColumn() {
  const c = canvas(18, 34), g = c.getContext('2d');
  rect(g, 0, 27, 18, 7, PAL.k); rect(g, 1, 28, 16, 5, PAL.g); rect(g, 1, 28, 16, 1, PAL.h);
  rect(g, 3, 5, 12, 23, PAL.k); rect(g, 4, 5, 10, 23, PAL.g); rect(g, 5, 5, 3, 23, PAL.G); rect(g, 6, 5, 1, 23, PAL.h);
  for (const y of [11, 19]) rect(g, 4, y, 10, 1, PAL.k);
  rect(g, 0, 0, 18, 7, PAL.k); rect(g, 1, 1, 16, 5, PAL.G); rect(g, 1, 1, 16, 1, PAL.h); rect(g, 1, 5, 16, 1, PAL.g);
  rect(g, 11, 13, 1, 4, PAL.k); rect(g, 12, 16, 1, 3, PAL.k);
  return c;
}

function buildTomb() {
  const c = canvas(16, 24), g = c.getContext('2d');
  rect(g, 0, 0, 16, 24, PAL.k); rect(g, 0, 1, 16, 13, PAL.G); rect(g, 0, 1, 16, 1, PAL.h); rect(g, 0, 13, 16, 1, PAL.g);
  rect(g, 7, 3, 2, 9, PAL.g); rect(g, 4, 5, 8, 2, PAL.g); rect(g, 0, 15, 16, 7, PAL.g); rect(g, 2, 17, 5, 4, PAL.k); rect(g, 9, 17, 5, 4, PAL.k);
  return c;
}

const FLOORS = ['#2b3331', '#2f3835', '#28302f', '#323b36'];
export function buildRoom(w) {
  const r = rng(hash(w.run.seed, w.node.row, w.node.col, 5)), c = canvas(RW, RH), g = c.getContext('2d');
  rect(g, 0, 0, RW, RH, PAL.k);
  for (let y = 2; y < GH - 1; y++)
    for (let x = 1; x < GW - 1; x++) {
      const px = x * T, py = y * T;
      rect(g, px, py, T, T, FLOORS[Math.floor(r() * 4)]);
      rect(g, px, py, T, 1, '#3b4640'); rect(g, px, py + 15, T, 1, '#1b2122'); rect(g, px + 15, py, 1, T, '#1b2122');
      if (r() < 0.16) { let cx = px + 3 + r() * 9, cy = py + 2; for (let i = 0; i < 9; i++) { rect(g, cx, cy, 1, 1, '#171c1e'); cx += Math.floor(r() * 3) - 1; cy += 1; } }
      if (r() < 0.05) { rect(g, px + 4, py + 6, 6, 1, PAL.b); rect(g, px + 3, py + 5, 2, 1, PAL.B); rect(g, px + 9, py + 7, 2, 1, PAL.B); }
      if (r() < 0.025) g.drawImage(SPR.skull.img, px + 4, py + 5);
      if (r() < 0.06) { g.fillStyle = 'rgba(84,24,30,.55)'; for (let i = 0; i < 14; i++) g.fillRect(px + 8 + Math.round((r() - 0.5) * 15), py + 8 + Math.round((r() - 0.5) * 11), 2, 1); }
    }
  if (w.node.type !== 'fight') {
    const cx = RW / 2, cy = 11.5 * T, col = w.node.type === 'boss' ? '#5a2027' : '#4c2030';
    for (const q of [62, 60, 44]) ringPx(g, cx, cy, q, col);
    for (let i = 0; i < 5; i++) { const a = (i * TAU) / 5 - TAU / 4, b = a + (TAU * 2) / 5; linePx(g, cx + Math.cos(a) * 60, cy + Math.sin(a) * 49, cx + Math.cos(b) * 60, cy + Math.sin(b) * 49, col); }
  }
  // верхняя стена: карниз, черепа, решётка выхода
  skullWall(g, 0, 5, RW, 22, r);
  rect(g, 0, 0, RW, 5, PAL.g); rect(g, 0, 4, RW, 1, PAL.k); rect(g, 0, 0, RW, 1, PAL.G);
  rect(g, 0, 27, RW, 5, PAL.g); rect(g, 0, 27, RW, 1, PAL.h); rect(g, 0, 31, RW, 1, PAL.k);
  rect(g, RW / 2 - 15, 3, 30, 29, PAL.k); rect(g, RW / 2 - 13, 5, 26, 27, PAL.G); rect(g, RW / 2 - 10, 8, 20, 24, PAL.k);
  for (let x = -8; x <= 8; x += 4) rect(g, RW / 2 + x - 1, 8, 1, 24, PAL.e);
  rect(g, RW / 2 - 10, 18, 20, 1, PAL.e);
  // боковые и нижняя
  for (const [x, edge] of [[0, 15], [RW - 16, 0]]) {
    rect(g, x, 32, 16, RH - 32, '#141620');
    for (let y = 32; y < RH; y += 10) { rect(g, x + (edge ? 9 : 1), y, 6, 9, PAL.g); rect(g, x + (edge ? 9 : 1), y, 6, 1, PAL.G); }
    rect(g, x + edge, 32, 1, RH - 32, PAL.k);
  }
  rect(g, 16, RH - 16, RW - 32, 16, '#141620');
  for (let x = 16; x < RW - 16; x += 14) { rect(g, x, RH - 15, 13, 6, PAL.g); rect(g, x, RH - 15, 13, 1, PAL.G); }
  // тень от верхней стены
  g.fillStyle = 'rgba(5,5,12,.4)'; g.fillRect(16, 32, RW - 32, 5);

  const props = [];
  for (let y = 2; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) {
    const t = w.grid[y * GW + x];
    if (t > 1) props.push({ y: y * T + 15, x: x * T, t });
  }
  const lamps = [[42, 32], [RW - 42, 32], [24, RH - 24], [RW - 24, RH - 24], [24, 150 + r() * 60], [RW - 24, 120 + r() * 80]];
  for (const [x, y] of lamps) for (const o of [-4, 0, 4]) { const h = 3 + Math.floor(r() * 4); rect(g, x + o - 1, y - h, 3, h + 1, PAL.k); rect(g, x + o - 1, y - h, 2, h, PAL.B); }
  return { img: c, g, props, lamps };
}

// ---------- частицы и реакция на события ----------
let parts = [], shake = 0, redFlash = 0, camX = null, camY = 0, lampOn = 1, heroR = 90, ghosts = [];

function burst(x, y, n, colors, v, life = 0.45) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, s = v * (0.3 + Math.random());
    parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: life * (0.5 + Math.random()), c: colors[Math.floor(Math.random() * colors.length)] });
  }
}

function splat(room, x, y, n, spread) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, d = Math.random() ** 2 * spread;
    rect(room.g, x + Math.cos(a) * d, y + Math.sin(a) * d * 0.7, 1 + Math.floor(Math.random() * 3), 1, Math.random() < 0.6 ? '#481820' : '#651f28');
  }
}

export function fx(room, ev) {
  const { t, x, y, v } = ev;
  if (t === 'hit') burst(x, y - 5, 3, [PAL.S, PAL.B], 60, 0.25);
  else if (t === 'kill') { burst(x, y - 5, 16, [PAL.S, PAL.R, PAL.B, PAL.W], 90); splat(room, x, y, 26, 14); if (v.champion) shake = 5; }
  else if (t === 'bossdead') { burst(x, y - 14, 90, [PAL.W, PAL.B, PAL.y, PAL.S], 170, 1.1); splat(room, x, y, 160, 46); shake = 12; }
  else if (t === 'hurt') { shake = 6; redFlash = 0.22; burst(x, y - 6, 14, [PAL.y, PAL.S, PAL.T], 100); splat(room, x, y, 12, 9); }
  else if (t === 'dead') { burst(x, y - 6, 50, [PAL.S, PAL.R, PAL.y], 120, 0.9); splat(room, x, y, 70, 20); }
  else if (t === 'nova') burst(x, y, 40, [PAL.S, PAL.T, PAL.R], v * 3.4, 0.4);
  else if (t === 'slam') { shake = Math.max(shake, 5); burst(x, y, 16, [PAL.e, PAL.h, PAL.S], 90); }
  else if (t === 'burst') { burst(x, y - 3, 18, [PAL.F, PAL.f, PAL.S], v * 4, 0.35); splat(room, x, y, 20, 16); }
  else if (t === 'wall' || t === 'ping') burst(x, y, 4, [PAL.B, PAL.e], 40, 0.2);
  else if (t === 'rise') burst(x, y, 10, [PAL.b, PAL.g, PAL.G], 50, 0.4);
  else if (t === 'roar') shake = 9;
  else if (t === 'dash') burst(x, y, 8, [PAL.V, PAL.v, PAL.R], 40, 0.35);
  else if (t === 'heal') burst(x, y - 8, 18, [PAL.y, PAL.Y], 60, 0.7);
}

export function resetFx() {
  parts = []; ghosts = []; shake = redFlash = 0; camX = null; lampOn = 1; heroR = 90;
}

// ---------- кадр боя ----------
export function drawWorld(w, room, inp, dt, t) {
  const { g, W, H } = view, h = w.hero;
  // камера: снизу остаётся место под большие пальцы
  const clampCam = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  const tx = clampCam(h.x - W / 2, -4, RW - W + 4), ty = clampCam(h.y - H * 0.46, -30 - view.top, RH - H + 56 + view.bottom);
  if (camX === null) { camX = tx; camY = ty; }
  camX += (tx - camX) * Math.min(1, dt * 9);
  camY += (ty - camY) * Math.min(1, dt * 9);
  shake = Math.max(0, shake - dt * 24);
  const s = calm.matches ? 0 : shake, cx = Math.round(camX + (Math.random() - 0.5) * s), cy = Math.round(camY + (Math.random() - 0.5) * s);

  rect(g, 0, 0, W, H, '#08070f');
  g.save();
  g.translate(-cx, -cy);
  g.drawImage(room.img, 0, 0);

  for (const z of w.spawns) { const k = 1 - z.t / 0.95; ringPx(g, z.x, z.y, 4 + k * (z.type === 'abbot' ? 20 : 7), PAL.S, 2, t * 3); }
  for (const f of w.fires) flame(g, f.x, f.y, t + f.x, f.t > 0.5 ? 2 : 1);
  for (const d of w.drops) g.drawImage(SPR.drop.img, Math.round(d.x - 2), Math.round(d.y - 2 - Math.abs(Math.sin(d.t * 5)) * 2));

  // всё, что стоит на полу, рисуем по глубине
  const list = room.props.map((p) => ({ y: p.y, f: () => (p.t === 2 ? g.drawImage(COLUMN(), p.x - 1, p.y - 33) : g.drawImage(TOMB(), p.x, p.y - 23)) }));
  for (const e of w.enemies) list.push({ y: e.y + 5, f: () => drawEnemy(g, w, e, t) });
  if (w.state !== 'dead') list.push({ y: h.y + 4, f: () => drawHero(g, w, dt) });
  list.sort((a, b) => a.y - b.y).forEach((o) => o.f());

  for (const b of bonesAt(w)) g.drawImage(SPR.bone.img, Math.round(b.x - 4), Math.round(b.y - 6));
  if (w.raven) sprite(g, Math.floor(t * 7) % 2 ? SPR.raven : SPR.ravenFly, w.raven.x, w.raven.y, w.raven.face > 0);
  for (const q of w.shots) {
    const l = Math.hypot(q.vx, q.vy) || 1, ux = q.vx / l, uy = q.vy / l, feather = q.kind === 'feather';
    linePx(g, q.x - ux * 7, q.y - uy * 7, q.x, q.y, feather ? PAL.u : PAL.S, feather ? 1 : 2);
    linePx(g, q.x - ux, q.y - uy, q.x + ux * 2, q.y + uy * 2, PAL.W, 1);
  }
  g.restore();

  // темнота и источники света
  const gloom = w.darkT > 0;
  lampOn += ((gloom ? 0 : 1) - lampOn) * Math.min(1, dt * 4);
  const want = w.state === 'dead' ? 20 : gloom ? 52 : 46 + 10 * Math.min(6, w.run.hp);
  heroR += (want - heroR) * Math.min(1, dt * 5);
  const flick = Math.sin(t * 11) * 1.5 + Math.sin(t * 23);
  beginDark(0.87);
  light(h.x - cx, h.y - 8 - cy, heroR + flick);
  if (lampOn > 0.15) for (const [x, y] of room.lamps) light(x - cx, y - 6 - cy, 40 * lampOn + Math.sin(t * 9 + x) * 2);
  for (const p of w.bolts) light(p.x - cx, p.y - cy, 12);
  for (const p of w.shots) light(p.x - cx, p.y - cy, 12);
  for (const f of w.fires) light(f.x - cx, f.y - cy, 21);
  if (w.nova) light(w.nova.x - cx, w.nova.y - cy, w.nova.r * 1.25);
  for (const e of w.enemies) if (e.type === 'abbot') light(e.x - cx, e.y - 20 - cy, 60);
  g.drawImage(dark, 0, 0);
  glow(g, h.x - cx, h.y - 8 - cy, 66, '#c8651c', 0.13);

  // то, что обязано быть видно и в темноте
  g.save();
  g.translate(-cx, -cy);
  if (lampOn > 0.15) for (const [x, y] of room.lamps) for (const o of [-4, 0, 4]) flame(g, x + o, y - 5, t);
  for (const e of w.enemies) drawSigns(g, w, e, t);
  for (const z of w.spawns) if (z.t < 0.5) ringPx(g, z.x, z.y, 3, PAL.x, 1, t * 5);
  for (const z of w.zones) {
    ringPx(g, z.x, z.y, z.r, PAL.x, 3, t * 2);
    ringPx(g, z.x, z.y, z.r * (1 - z.t / z.top), PAL.T);
  }
  for (const f of w.fuses) { const k = 1 - f.t / 0.55; rect(g, f.x - 3 - k * 3, f.y - 4 - k * 3, 6 + k * 6, 6 + k * 6, Math.floor(t * 20) % 2 ? PAL.F : PAL.W); }
  for (const p of w.bolts) {
    const x = Math.round(p.x), y = Math.round(p.y);
    rect(g, x - 3, y - 2, 6, 4, '#1c4a4a'); rect(g, x - 2, y - 3, 4, 6, '#1c4a4a');
    rect(g, x - 2, y - 2, 4, 4, PAL.c); rect(g, x - 1, y - 1, 2, 2, '#f2fffa');
  }
  if (w.nova) {
    const k = w.nova.t / 0.4;
    for (const o of [0, 2, 5]) ringPx(g, w.nova.x, w.nova.y, Math.max(1, w.nova.r * Math.sqrt(k) - o), o ? PAL.R : PAL.T);
  }
  for (const p of parts) {
    p.t -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy *= 0.94;
    if (p.t > 0) rect(g, p.x, p.y, p.t > 0.25 ? 2 : 1, p.t > 0.25 ? 2 : 1, p.c);
  }
  parts = parts.filter((p) => p.t > 0);
  g.restore();

  if (redFlash > 0) { redFlash -= dt; rect(g, 0, 0, W, H, `rgba(150,24,24,${Math.max(0, redFlash) * 1.6})`); }
  drawHud(w, inp, t);
}

let column, tomb;
const COLUMN = () => (column ||= buildColumn());
const TOMB = () => (tomb ||= buildTomb());

function drawHero(g, w, dt) {
  const h = w.hero;
  if (h.dash > 0) ghosts.push({ x: h.x, y: h.y, f: h.face, t: 0.25 });
  for (const q of ghosts) { q.t -= dt; g.globalAlpha = Math.max(0, q.t * 2); sprite(g, SPR.hero, q.x, q.y + 5, q.f < 0, 0, SPR.hero.img); }
  ghosts = ghosts.filter((q) => q.t > 0);
  g.globalAlpha = 1;
  shadow(g, h.x, h.y + 3, 6);
  if (h.inv > 0 && h.dash <= 0 && Math.floor(h.inv * 14) % 2) return;
  sprite(g, SPR.hero, h.x, h.y + 5, h.face < 0, h.moving ? h.step : 0);
}

function drawEnemy(g, w, e, t) {
  const s = SPR[e.type];
  const float = e.type === 'plach' ? Math.round(Math.sin(t * 3 + e.x) * 1.5) - 2 : 0;
  const wind = e.s === 'aim' || (e.s === 'rush' && e.type === 'abbot') ? Math.round(Math.sin(t * 60)) : 0;
  shadow(g, e.x, e.y + 4, e.type === 'abbot' ? 17 : e.r);
  const x = e.x + wind, y = e.y + 6 + float, flip = e.type === 'hound' && e.face < 0, step = e.s === 'walk' ? e.step : 0;
  if (e.champion) for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1]]) sprite(g, s, x + ox, y + oy, flip, step, s.gold);
  sprite(g, s, x, y, flip, step, e.flash > 0 ? s.white : s.img);
}

function drawSigns(g, w, e, t) {
  const s = SPR[e.type], left = Math.round(e.x - s.w / 2), top = Math.round(e.y + 6 - s.h) + (e.type === 'plach' ? Math.round(Math.sin(t * 3 + e.x) * 1.5) - 2 : 0) - (e.s === 'walk' ? Math.floor(e.step / 7) % 2 : 0);
  const flip = e.type === 'hound' && e.face < 0;
  for (const [x, y, c] of s.eyes) rect(g, left + (flip ? s.w - 1 - x : x), top + y, 1, 1, c);
  if (e.type === 'hound' && e.s === 'aim') linePx(g, e.x, e.y, e.x + Math.cos(e.ang) * 78, e.y + Math.sin(e.ang) * 78, PAL.x, 1, 3);
  if (e.type === 'abbot' && e.s === 'rush') for (const o of [-9, 9]) {
    const ox = -Math.sin(e.ang) * o, oy = Math.cos(e.ang) * o;
    linePx(g, e.x + ox, e.y + oy, e.x + ox + Math.cos(e.ang) * 170, e.y + oy + Math.sin(e.ang) * 170, PAL.x, 1, 4);
  }
  if (e.s === 'cast') {
    const k = 1 - e.t / (e.type === 'psalm' ? 1 : 0.5);
    if (e.type === 'psalm') ringPx(g, e.x, e.y + 3, 4 + k * 12, PAL.T, 2, t * 4);
    else rect(g, e.x - 1 - k * 2, top - 3 - k * 2, 2 + k * 4, 2 + k * 4, PAL.c);
  }
}

// ---------- интерфейс боя ----------
export const dashSpot = () => ({ x: view.W - 32, y: view.H - 40 - view.bottom, r: 20 });
/** Подсказка живёт в самом низу, поэтому джойстик в покое показываем чуть выше. */
const stickSpot = () => ({ x: 38, y: view.H - 44 - view.bottom });

function drawHud(w, inp, t) {
  const { g, W, top } = view, run = w.run;
  // подложка: свечи здоровья не должны путаться со свечами на стене
  rect(g, 0, 0, W, top + 26, '#0b0912');
  for (let y = 0; y < 8; y++) for (let x = 0; x < W; x++) if (BAYER[(y % 4) * 4 + (x % 4)] / 2 > y) rect(g, x, top + 26 + y, 1, 1, '#0b0912');
  for (let i = 0; i < run.max; i++) {
    const on = i < run.hp, s = SPR[on ? 'hpOn' : 'hpOff'], x = 5 + i * 9, y = top + 7;
    g.drawImage(s.img, x, y);
    if (on) flame(g, x + 4, y, t + i);
  }
  // волны
  if (w.node.type !== 'boss') for (let i = 0; i < w.waves.length; i++) {
    g.globalAlpha = i < w.wave ? 1 : 0.35;
    rect(g, 6 + i * 7, top + 21, 5, 3, PAL.k); rect(g, 7 + i * 7, top + 22, 3, 1, i < w.wave ? PAL.S : PAL.e);
    g.globalAlpha = 1;
  }
  // чаша
  const cx = W - 42, cy = top + 6, fill = Math.min(1, run.cup / w.st.need), rows = Math.round(fill * 7);
  for (let i = 0; i < rows; i++) { const y = 9 - i, half = y >= 9 ? 2 : y >= 8 ? 3 : y >= 6 ? 4 : 4; rect(g, cx + 7 - half, cy + y, half * 2, 1, i === rows - 1 ? PAL.T : PAL.S); }
  g.drawImage(SPR.cup.img, cx, cy);

  const boss = w.boss();
  if (boss) {
    const bw = W - 40, y = top + 44;
    g.font = '8px Tiny5'; g.textAlign = 'center'; g.fillStyle = PAL.k; g.fillText('Настоятель', W / 2 + 1, y - 3); g.fillStyle = PAL.W; g.fillText('Настоятель', W / 2, y - 4);
    rect(g, 19, y, bw + 2, 7, PAL.k); rect(g, 20, y + 1, bw, 5, PAL.b); rect(g, 21, y + 2, bw - 2, 3, PAL.r);
    rect(g, 21, y + 2, Math.max(0, Math.round((bw - 2) * (boss.hp / boss.top))), 3, PAL.S);
    for (const k of [1 / 3, 2 / 3]) rect(g, 21 + (bw - 2) * k, y + 1, 1, 5, PAL.k);
  }

  // рывок
  const d = dashSpot(), ready = w.hero.dashCd <= 0, part = 1 - w.hero.dashCd / w.st.dashCd;
  g.globalAlpha = ready ? 0.95 : 0.6;
  for (let y = -17; y <= 17; y++) { const hw = Math.floor(Math.sqrt(17 * 17 - y * y)); rect(g, d.x - hw, d.y + y, hw * 2, 1, y > 17 - part * 34 ? (ready ? '#5a1b24' : '#35141c') : '#15121f'); }
  g.globalAlpha = 1;
  ringPx2(g, d.x, d.y, 18, ready ? PAL.B : PAL.s);
  ringPx2(g, d.x, d.y, 16, PAL.k);
  g.globalAlpha = ready ? 1 : 0.5;
  g.drawImage(SPR.haste.img, d.x - 7, d.y - 6);
  g.globalAlpha = 1;

  const st = inp.stick, base = st || stickSpot();
  g.globalAlpha = st ? 0.8 : 0.35;
  ringPx2(g, base.x, base.y, 21, PAL.B);
  const kx = base.x + (st ? inp.x * 15 : 0), ky = base.y + (st ? inp.y * 15 : 0);
  for (let y = -7; y <= 7; y++) { const hw = Math.floor(Math.sqrt(50 - y * y)); rect(g, kx - hw, ky + y, hw * 2, 1, y < -3 ? PAL.W : y > 3 ? PAL.b : PAL.B); }
  g.globalAlpha = 1;
}

function ringPx2(g, x, y, r, color) {
  g.fillStyle = color;
  const n = r * 7;
  for (let i = 0; i < n; i++) g.fillRect(Math.round(x + Math.cos((i / n) * TAU) * r), Math.round(y + Math.sin((i / n) * TAU) * r), 1, 1);
}

// ---------- заставка ----------
const LOGO = [
  ['###...###', '.##..###.', '.##.###..', '.##.##...', '.####....', '.###.....', '.####....', '.##.##...', '.##.###..', '.##..###.', '.##...##.', '####..###', '.#......#'],
  ['...###...', '..#####..', '.###.###.', '###...###', '##..#..##', '##..#..##', '##..#..##', '##..#..##', '##..#..##', '###...###', '.###.###.', '..#####..', '....#....'],
  ['...###..#', '..#####.#', '.###..###', '###....##', '##..#...#', '##..#....', '##..#....', '##..#...#', '##..#..##', '###...###', '.###.###.', '..#####..', '....#....'],
  ['#.......#', '#########', '#########', '##.###.##', '#..###..#', '...###...', '...###...', '...###...', '...###...', '...###...', '..#####..', '.#######.', '....#....'],
  ['####.####', '.##...##.', '.##...##.', '.##...##.', '.##.#.##.', '.#######.', '.#######.', '.##.#.##.', '.##...##.', '.##...##.', '.##...##.', '####.####', '.#.....#.'],
  ['####.####', '.##...##.', '.##..###.', '.##..###.', '.##.####.', '.##.#.##.', '.####.##.', '.###..##.', '.###..##.', '.##...##.', '.##...##.', '####.####', '.#.....#.'],
  ['####.###.', '.##...##.', '.##...##.', '.##...##.', '.##.#.##.', '.##.#.##.', '.##.#.##.', '.##...##.', '.##...##.', '.##...##.', '.########', '.########', '........#'],
  ['....#....', '...###...', '...###...', '..##.##..', '..##.##..', '..##.##..', '.##...##.', '.##.#.##.', '.#######.', '.##...##.', '.##...##.', '####.####', '.#.....#.'],
];
let logo;
function buildLogo() {
  const k = 2, c = canvas(LOGO.length * 10 * k + 4, 13 * k + 16), g = c.getContext('2d'), r = rng(9);
  const cells = [];
  LOGO.forEach((rows, i) => rows.forEach((row, y) => [...row].forEach((ch, x) => ch === '#' && cells.push([(i * 10 + x) * k + 2, y * k + 2, y]))));
  for (const [x, y] of cells) rect(g, x - 2, y - 2, k + 4, k + 5, PAL.k);
  const shades = [PAL.Y, PAL.W, PAL.W, PAL.W, '#dccda2', '#dccda2', PAL.B, PAL.B, PAL.B, '#9c8c68', '#9c8c68', PAL.b, PAL.b];
  for (const [x, y, row] of cells) { rect(g, x, y, k, k, shades[row]); if (r() < 0.12) rect(g, x + 1, y + 1, 1, 1, PAL.b); }
  // воск стекает с букв
  for (const [x, y, row] of cells) if (row === 11 && r() < 0.3) { const l = 3 + Math.floor(r() * 8); rect(g, x - 1, y + 2, 4, l + 2, PAL.k); rect(g, x, y + 2, 2, l, PAL.b); rect(g, x, y + 1 + l, 2, 1, PAL.B); }
  return c;
}

let scene, sceneKey;
/** Арка в стене черепов; в нише стоит то, к чему пришёл герой. */
function buildScene(what, ground) {
  const { W, H } = view, mid = Math.round(W / 2), key = `${W}x${H}x${what}x${ground}`;
  if (sceneKey === key) return;
  sceneKey = key;
  scene = canvas(W, H);
  const s = scene.getContext('2d'), r = rng(3);
  s.imageSmoothingEnabled = false;
  skullWall(s, 0, 0, W, ground, r);
  const arch = (R, h, wall) => {
    for (let y = 0; y < h; y++) {
      const hw = y < R ? Math.round(Math.sqrt(1 - ((R - y) / R) ** 2) * R) : R;
      rect(s, mid - hw, ground - h + y, hw * 2, 1, wall ? (y % 13 ? PAL.g : PAL.k) : '#0a0913');
      if (wall) rect(s, mid - hw, ground - h + y, 1, 1, PAL.h);
    }
  };
  arch(47, 104, true);
  arch(34, 98, false);
  const img = SPR[what].img;
  if (what === 'abbot') { s.globalAlpha = 0.5; s.drawImage(img, mid - 20, ground - 62); s.globalAlpha = 1; } else s.drawImage(img, mid - 21, ground - 42, 42, 42);
  rect(s, 0, ground, W, H - ground, '#222a29');
  for (let i = 0; i < 12; i++) { const y = ground + 5 + i * (5 + i * 1.4); rect(s, 0, y, W, 1, '#161b1c'); for (let x = (i % 2) * 17 - 8; x < W; x += 34 + i * 4) rect(s, x, y - 4 - i, 1, 4 + i, '#161b1c'); }
  for (const [ox, h] of CANDLES) { rect(s, mid + ox - 2, ground + 9 - h, 5, h + 1, PAL.k); rect(s, mid + ox - 1, ground + 9 - h, 3, h, PAL.B); rect(s, mid + ox - 1, ground + 9 - h, 1, h, PAL.W); }
}

export function drawPlace(type, t) {
  const { g, W, H, top } = view, mid = Math.round(W / 2), ground = Math.max(top + 74, Math.round(H * 0.25));
  buildScene(`n_${type}`, ground);
  g.drawImage(scene, 0, 0);
  beginDark(0.95);
  light(mid, ground - 14, 60 + Math.sin(t * 8) * 1.6);
  for (const [ox, h] of CANDLES) light(mid + ox, ground + 4 - h, 34 + Math.sin(t * 7 + ox) * 2);
  g.drawImage(dark, 0, 0);
  glow(g, mid, ground - 12, 66, '#c8651c', type === 'rest' ? 0.28 : 0.12);
  for (const [ox, h] of CANDLES) flame(g, mid + ox + 0.5, ground + 9 - h, t + ox, 2);
}

export function drawTitle(t) {
  const { g, W, H, top } = view, mid = Math.round(W / 2), ground = Math.min(Math.round(H * 0.63), H - view.bottom - 126);
  const logoY = top + Math.min(42, Math.max(8, ground - top - 118));
  buildScene('abbot', ground);
  g.drawImage(scene, 0, 0);
  sprite(g, SPR.hero, mid, ground + 26, false);
  beginDark(0.95);
  light(mid, ground + 14, 74 + Math.sin(t * 8) * 1.6);
  for (const [ox, h] of CANDLES) light(mid + ox, ground + 4 - h, 38 + Math.sin(t * 7 + ox) * 2);
  for (const [ox, r] of [[0, 66], [-45, 48], [45, 48]]) light(mid + ox, logoY + 18, r);
  g.drawImage(dark, 0, 0);
  glow(g, mid, ground + 10, 75, '#c8651c', 0.16);
  for (const [ox, h] of CANDLES) flame(g, mid + ox + 0.5, ground + 9 - h, t + ox, 2);
  const blink = Math.floor(t * 1.3) % 7;
  if (blink) for (const [x, y] of SPR.abbot.eyes) rect(g, mid - 20 + x, ground - 62 + y, 1, 1, PAL.x);
  logo ||= buildLogo();
  g.drawImage(logo, Math.round(mid - logo.width / 2) + 1, logoY);
}
const CANDLES = [[-62, 14], [-55, 20], [-48, 11], [47, 12], [54, 22], [61, 15]];

// ---------- карта этажа ----------
export function mapPos() {
  const { W, H, top, bottom } = view, y0 = H - bottom - 110, y1 = top + 40, gap = (y0 - y1) / 9;
  return {
    gap,
    at: (row, col) => ({ x: Math.round(row === 9 ? W / 2 : 24 + (col * (W - 48)) / 3 + ((row * 7 + col * 5) % 7) - 3), y: Math.round(y0 - row * gap) }),
  };
}

let mapBg, mapKey;
export function drawMap({ run, map, sel, open }, t) {
  const { g, W, H, top } = view, pos = mapPos(), key = `${W}x${H}x${top}`;
  if (mapKey !== key) {
    mapKey = key;
    mapBg = canvas(W, H);
    const b = mapBg.getContext('2d'), r = rng(12);
    rect(b, 0, 0, W, H, '#1a2021');
    for (let y = 0; y < H; y += 9) for (let x = -(y % 18); x < W; x += 18) { rect(b, x, y, 17, 8, ['#222a2a', '#262f2d', '#1f2626'][Math.floor(r() * 3)]); rect(b, x, y, 17, 1, '#2e3835'); }
    skullWall(b, 0, 0, W, pos.at(9, 0).y + 12, r);
    rect(b, 0, pos.at(9, 0).y + 12, W, 3, PAL.g); rect(b, 0, pos.at(9, 0).y + 12, W, 1, PAL.h);
  }
  g.drawImage(mapBg, 0, 0);
  const here = run.at ? pos.at(run.at.row, run.at.col) : { x: W / 2, y: pos.at(0, 0).y + 20 };
  beginDark(0.72);
  light(here.x, here.y, 78 + Math.sin(t * 9) * 1.5);
  light(W / 2, pos.at(9, 0).y, 34);
  g.drawImage(dark, 0, 0);

  const been = (r, c) => run.at && r <= run.at.row && run.path[r] === c;
  map.forEach((row, r) => row.forEach((n, c) => n?.next.forEach((to) => {
    const a = pos.at(r, c), b = pos.at(r + 1, to), walked = been(r, c) && been(r + 1, to), can = open(r + 1, to) && run.at?.col === c;
    linePx(g, a.x, a.y, b.x, b.y, walked ? PAL.S : can ? PAL.y : PAL.b, 1, walked ? 0 : 2);
  })));
  map.forEach((row, r) => row.forEach((n, c) => {
    if (!n) return;
    const p = pos.at(r, c), can = open(r, c), picked = sel && sel.row === r && sel.col === c, s = SPR[`n_${n.type}`];
    for (let y = -10; y <= 10; y++) { const hw = Math.floor(Math.sqrt(100 - y * y)); rect(g, p.x - hw, p.y + y, hw * 2, 1, picked ? '#4a1a22' : '#0f0d17'); }
    if (picked || can) ringPx2(g, p.x, p.y, 10 + (can && !picked ? Math.round((Math.sin(t * 5) + 1) / 2) : 0), picked ? PAL.W : PAL.y);
    g.globalAlpha = been(r, c) ? 0.35 : can || picked ? 1 : 0.72;
    g.drawImage(s.img, p.x - 7, p.y - 7);
    g.globalAlpha = 1;
    if (been(r, c)) { linePx(g, p.x - 5, p.y - 5, p.x + 4, p.y + 4, PAL.S, 2); linePx(g, p.x + 4, p.y - 5, p.x - 5, p.y + 4, PAL.S, 2); }
  }));
  if (run.at) sprite(g, SPR.hero, here.x, here.y + 8, false);
}
