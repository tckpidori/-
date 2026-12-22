import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { coordToKey, keyToCoord, MAP_SIZE } from '../engine/map';
import { Flipped, screenX, screenY } from './orient';

/*
  Камера: карта занимает весь экран, панели лежат поверх неё.
  Двигается пальцем или мышью (с инерцией), масштаб — щипок, колесо, кнопка.
  Панели помечены data-inset: камера знает, что под ними, и не прячет туда нужную клетку.
*/

const MAX_CELL = 230;
const MIN_START_CELL = 54;
const MAX_START_CELL = 165;
/** Сколько клеток помещается по короткой стороне свободного места в начале боя. */
const START_CELLS = 6;
/** Сдвиг пальца, после которого жест считается перетаскиванием, а не нажатием на клетку. */
const DRAG_PX = 8;
const ANIM_MS = 260;

interface View {
  cell: number;
  x: number;
  y: number;
}

interface Screen {
  w: number;
  h: number;
  /** Что закрыто постоянными панелями и что — открытой панелью приказов. */
  top: number;
  bottom: number;
  panelRight: number;
  panelBottom: number;
}

const ZERO: Screen = { w: 0, h: 0, top: 0, bottom: 0, panelRight: 0, panelBottom: 0 };

/** Просьба показать клетку; n отличает повторные просьбы. margin — запас вокруг, в клетках. */
export interface Focus {
  key?: string;
  /** Взять в кадр все эти клетки, меняя и масштаб; пустой список — всю карту. Когда просьба снята, камера возвращается. */
  keys?: string[];
  n: number;
  margin?: number;
}

export type Anchor = 'center' | 'end';
export type DragTone = 'move' | 'attack' | 'fire' | 'air';

export interface MapViewProps {
  children: ReactNode;
  focus?: Focus | null;
  /** Какую часть карты показать в начале, если вся не влезает: середину или низ. */
  anchor?: Anchor;
  /** Клетка, с которой палец тянет приказ, а не карту (выбранная, с готовыми ротами). */
  orderFrom?: string | null;
  /** Чем станет приказ, если отпустить палец на клетке; null — ничем. */
  orderTone?: (key: string) => DragTone | null;
  onOrder?: (key: string) => void;
  /** Какая панель открыта: от неё зависит, сколько карты видно. */
  panel?: boolean | string;
  /** Растёт при каждом нажатии «вся карта / ближе». */
  fitRequest?: number;
}

const fitCell = (s: Screen) => Math.max(20, Math.min(s.w - 24, s.h - s.top - s.bottom - 24) / MAP_SIZE);

function clampView(v: View, s: Screen): View {
  const cell = Math.min(MAX_CELL, Math.max(Math.min(fitCell(s), MAX_CELL), v.cell));
  const size = cell * MAP_SIZE;
  const m = cell * 0.5;
  const axis = (pos: number, from: number, to: number, toPanel: number) => {
    const mid = (from + to - size) / 2;
    return Math.min(Math.max(from + m, mid), Math.max(Math.min(toPanel - size - m, mid), pos));
  };
  return {
    cell,
    x: axis(v.x, 0, s.w, s.w - s.panelRight),
    y: axis(v.y, s.top, s.h - s.bottom, s.h - Math.max(s.bottom, s.panelBottom)),
  };
}

function framed(cell: number, s: Screen, anchor: Anchor): View {
  const size = cell * MAP_SIZE;
  const free = s.h - s.top - s.bottom;
  const y = anchor === 'end' && size > free ? s.h - s.bottom - size - cell * 0.15 : s.top + (free - size) / 2;
  return clampView({ cell, x: (s.w - size) / 2, y }, s);
}

function startCell(s: Screen): number {
  const wish = Math.min(s.w, s.h - s.top - s.bottom) / START_CELLS;
  return Math.max(fitCell(s), Math.min(MAX_START_CELL, Math.max(MIN_START_CELL, wish)));
}

/** Вид, в котором все клетки помещаются в свободную от панелей часть экрана. */
function frameOf(keys: string[], s: Screen, flip: boolean): View {
  const all = keys.length === 0;
  const cols = all ? [0, MAP_SIZE - 1] : keys.map((k) => screenX(flip, keyToCoord(k).col));
  const rows = all ? [0, MAP_SIZE - 1] : keys.map((k) => screenY(flip, keyToCoord(k).row));
  const pad = all ? 0.25 : 1;
  const [x0, x1] = [Math.min(...cols) - pad, Math.max(...cols) + 1 + pad];
  const [y0, y1] = [Math.min(...rows) - pad, Math.max(...rows) + 1 + pad];
  const w = s.w - s.panelRight;
  const bottom = s.h - Math.max(s.bottom, s.panelBottom);
  const h = bottom - s.top;
  const whole = Math.min(w, h) / (MAP_SIZE + 0.5);
  const cell = Math.max(whole, Math.min(MAX_START_CELL, w / (x1 - x0), h / (y1 - y0)));
  const size = cell * MAP_SIZE;
  const axis = (from: number, to: number, a: number, b: number) => {
    if (size <= to - from) return (from + to - size) / 2;
    return Math.min(from + cell * 0.4, Math.max(to - size - cell * 0.4, (from + to) / 2 - ((a + b) / 2) * cell));
  };
  return { cell, x: axis(0, w, x0, x1), y: axis(s.top, bottom, y0, y1) };
}

export function MapView({ children, focus, anchor = 'center', orderFrom, orderTone, onOrder, panel = false, fitRequest = 0 }: MapViewProps) {
  const flip = useContext(Flipped);
  const ref = useRef<HTMLDivElement>(null);
  const [view, setViewState] = useState<View>({ cell: 0, x: 0, y: 0 });
  /** Размер клетки, под который свёрстана карта; во время жеста разница — масштабом, после — пересвёрстываем, чтобы не мылило. */
  const [laid, setLaid] = useState(0);
  const [anim, setAnim] = useState(false);
  const [moving, setMoving] = useState(false);
  const [order, setOrder] = useState<{ from: string; to: string | null } | null>(null);
  const screen = useRef<Screen>(ZERO);
  const viewRef = useRef(view);
  const touched = useRef(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ x: number; y: number; mode: 'wait' | 'pan' | 'pinch' | 'order'; dist: number; vx: number; vy: number; t: number } | null>(null);
  const swallowClick = useRef(false);
  const settleTimer = useRef(0);
  const glide = useRef(0);

  const setView = useCallback((v: View) => {
    viewRef.current = v;
    setViewState(v);
  }, []);

  const settle = useCallback((delay: number) => {
    clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => {
      setAnim(false);
      setLaid(viewRef.current.cell);
    }, delay);
  }, []);

  const animate = useCallback(
    (v: View) => {
      cancelAnimationFrame(glide.current);
      setAnim(true);
      setView(v);
      settle(ANIM_MS);
    },
    [setView, settle],
  );

  const measure = useCallback((): Screen => {
    const el = ref.current!;
    const r = el.getBoundingClientRect();
    const s: Screen = { ...ZERO, w: r.width, h: r.height };
    for (const node of el.closest('.shell')?.querySelectorAll<HTMLElement>('[data-inset]') ?? []) {
      const q = node.getBoundingClientRect();
      if (q.width === 0 || q.height === 0) continue;
      if (node.dataset.inset === 'top') s.top = Math.max(s.top, q.bottom - r.top);
      else if (node.dataset.inset === 'bottom') s.bottom = Math.max(s.bottom, r.bottom - q.top);
      else if (q.width > r.width * 0.6) s.panelBottom = r.bottom - q.top;
      else s.panelRight = r.right - q.left;
    }
    screen.current = s;
    return s;
  }, []);

  // Размер экрана (поворот телефона, окно): до первого касания — стартовый вид, потом сохраняем середину.
  useLayoutEffect(() => {
    const el = ref.current!;
    const place = () => {
      const old = screen.current;
      const s = measure();
      if (s.w === 0 || s.h === 0 || (old.w === s.w && old.h === s.h)) return;
      const v = viewRef.current;
      let next: View;
      if (!touched.current || v.cell === 0) next = framed(startCell(s), s, anchor);
      else next = clampView({ cell: v.cell, x: v.x + (s.w - old.w) / 2, y: v.y + (s.h - old.h) / 2 }, s);
      setView(next);
      setLaid(next.cell);
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [, remeasured] = useState(0);
  useLayoutEffect(() => {
    measure();
    remeasured((n) => n + 1);
  }, [panel, measure]);

  // Экран перешёл к другой стороне — показать её край карты.
  const firstAnchor = useRef(true);
  useEffect(() => {
    if (firstAnchor.current) {
      firstAnchor.current = false;
      return;
    }
    animate(framed(startCell(measure()), screen.current, anchor));
  }, [anchor, animate, measure]);

  // Показать клетку: сдвинуть карту ровно настолько, чтобы клетка вышла из-под панелей.
  const beforeFrame = useRef<View | null>(null);
  useEffect(() => {
    if (pointers.current.size > 0) return;
    if (focus?.keys) {
      const s = measure();
      beforeFrame.current ??= viewRef.current;
      touched.current = true;
      animate(frameOf(focus.keys, s, flip));
      return;
    }
    const back = beforeFrame.current;
    beforeFrame.current = null;
    if (back) animate(clampView(back, measure()));
    if (!focus?.key) return;
    const s = measure();
    const v = viewRef.current;
    const { col, row } = keyToCoord(focus.key);
    const m = (focus.margin ?? 0.3) * v.cell;
    const axis = (pos: number, i: number, from: number, to: number) => {
      const a = pos + i * v.cell - m;
      const b = pos + (i + 1) * v.cell + m;
      if (b - a > to - from) return pos + (from + to) / 2 - (a + b) / 2;
      return a < from ? pos + from - a : b > to ? pos + to - b : pos;
    };
    const x = axis(v.x, screenX(flip, col), 0, s.w - s.panelRight);
    const y = axis(v.y, screenY(flip, row), s.top, s.h - Math.max(s.bottom, s.panelBottom));
    if (Math.abs(x - v.x) < 1 && Math.abs(y - v.y) < 1) return;
    animate(clampView({ cell: v.cell, x, y }, s));
  }, [focus, animate, measure, flip]);

  // «Вся карта» ↔ «ближе».
  useEffect(() => {
    if (fitRequest === 0) return;
    touched.current = true;
    const s = measure();
    const fit = fitCell(s);
    const whole = viewRef.current.cell <= fit * 1.02;
    animate(framed(whole ? Math.max(startCell(s), fit * 1.35) : fit, s, anchor));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitRequest]);

  const zoomAt = useCallback(
    (factor: number, cx: number, cy: number) => {
      touched.current = true;
      const v = viewRef.current;
      const s = screen.current;
      const cell = Math.min(MAX_CELL, Math.max(fitCell(s), v.cell * factor));
      const k = cell / v.cell;
      setView(clampView({ cell, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }, s));
    },
    [setView],
  );

  useEffect(() => {
    const el = ref.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cancelAnimationFrame(glide.current);
      setAnim(false);
      measure();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
      settle(160);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt, settle, measure]);

  useEffect(
    () => () => {
      clearTimeout(settleTimer.current);
      cancelAnimationFrame(glide.current);
    },
    [],
  );

  function keyAt(clientX: number, clientY: number): string | null {
    const r = ref.current!.getBoundingClientRect();
    const v = viewRef.current;
    // Поворот на 180° обратен сам себе, поэтому те же функции переводят экран в клетку.
    const col = screenX(flip, Math.floor((clientX - r.left - v.x) / v.cell));
    const row = screenY(flip, Math.floor((clientY - r.top - v.y) / v.cell));
    return col >= 0 && col < MAP_SIZE && row >= 0 && row < MAP_SIZE ? coordToKey({ col, row }) : null;
  }

  function onPointerDown(e: ReactPointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    cancelAnimationFrame(glide.current);
    measure();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length > 1) {
      setOrder(null);
      setAnim(false);
      setMoving(true);
      gesture.current = { x: 0, y: 0, mode: 'pinch', dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), vx: 0, vy: 0, t: 0 };
    } else {
      gesture.current = { x: e.clientX, y: e.clientY, mode: 'wait', dist: 0, vx: 0, vy: 0, t: e.timeStamp };
    }
  }

  function onPointerMove(e: ReactPointerEvent) {
    const prev = pointers.current.get(e.pointerId);
    const g = gesture.current;
    if (!prev || !g) return;
    const before = [...pointers.current.values()];
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];

    if (pts.length >= 2) {
      // Щипок: масштаб вокруг середины между пальцами, и карта едет за этой серединой.
      const r = ref.current!.getBoundingClientRect();
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const cx = (pts[0].x + pts[1].x) / 2;
      const cy = (pts[0].y + pts[1].y) / 2;
      const v = viewRef.current;
      viewRef.current = { ...v, x: v.x + cx - (before[0].x + before[1].x) / 2, y: v.y + cy - (before[0].y + before[1].y) / 2 };
      zoomAt(g.dist > 0 && dist > 0 ? dist / g.dist : 1, cx - r.left, cy - r.top);
      g.dist = dist;
      return;
    }

    if (g.mode === 'wait') {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < DRAG_PX) return;
      ref.current!.setPointerCapture(e.pointerId);
      const from = keyAt(g.x, g.y);
      if (from && from === orderFrom && onOrder) g.mode = 'order';
      else {
        g.mode = 'pan';
        touched.current = true;
        setAnim(false);
        setMoving(true);
      }
    }
    if (g.mode === 'order') {
      const to = keyAt(e.clientX, e.clientY);
      setOrder({ from: orderFrom!, to: to === orderFrom ? null : to });
      return;
    }
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    const dt = Math.max(1, e.timeStamp - g.t);
    g.t = e.timeStamp;
    g.vx = g.vx * 0.6 + (dx / dt) * 0.4;
    g.vy = g.vy * 0.6 + (dy / dt) * 0.4;
    const v = viewRef.current;
    setView(clampView({ cell: v.cell, x: v.x + dx, y: v.y + dy }, screen.current));
  }

  /** Карта докатывается после броска пальцем. */
  function startGlide(vx: number, vy: number) {
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(40, now - last);
      last = now;
      const v = viewRef.current;
      setView(clampView({ cell: v.cell, x: v.x + vx * dt, y: v.y + vy * dt }, screen.current));
      const k = Math.exp(-dt / 160);
      vx *= k;
      vy *= k;
      if (Math.hypot(vx, vy) > 0.02) glide.current = requestAnimationFrame(tick);
    };
    glide.current = requestAnimationFrame(tick);
  }

  function onPointerEnd(e: ReactPointerEvent) {
    if (!pointers.current.delete(e.pointerId)) return;
    const g = gesture.current;
    if (!g) return;
    if (g.mode !== 'wait') swallowClick.current = true;
    if (pointers.current.size > 0) {
      // После щипка остался один палец — продолжаем двигать карту.
      const rest = [...pointers.current.values()][0];
      gesture.current = { x: rest.x, y: rest.y, mode: 'pan', dist: 0, vx: 0, vy: 0, t: e.timeStamp };
      return;
    }
    gesture.current = null;
    setMoving(false);
    if (g.mode === 'order') {
      const to = e.type === 'pointerup' ? keyAt(e.clientX, e.clientY) : null;
      setOrder(null);
      if (to && to !== orderFrom && orderTone?.(to)) onOrder?.(to);
    }
    if (g.mode === 'pan' && e.type === 'pointerup' && e.timeStamp - g.t < 60 && Math.hypot(g.vx, g.vy) > 0.15) startGlide(g.vx, g.vy);
    if (g.mode === 'pan' || g.mode === 'pinch') settle(0);
    // Нажатие сразу после жеста гасим один раз.
    setTimeout(() => (swallowClick.current = false), 0);
  }

  const { cell, x, y } = view;
  const s = screen.current;
  const floor = s.h - Math.max(s.bottom, s.panelBottom);
  const tone = order?.to ? (orderTone?.(order.to) ?? null) : null;
  const center = (key: string) => {
    const c = keyToCoord(key);
    return { x: (screenX(flip, c.col) + 0.5) * 100, y: (screenY(flip, c.row) + 0.5) * 100 };
  };

  return (
    <div
      ref={ref}
      className={`mapview${moving ? ' is-moving' : ''}${anim ? ' is-anim' : ''}${order ? ' is-ordering' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onFocusCapture={(e) => {
        // Клавиатура увела фокус на клетку за краем — подвинуть карту.
        const key = (e.target as HTMLElement).dataset.key;
        if (!key || !(e.target as HTMLElement).matches(':focus-visible')) return;
        const c = keyToCoord(key);
        const v = viewRef.current;
        const px = v.x + (screenX(flip, c.col) + 0.5) * v.cell;
        const py = v.y + (screenY(flip, c.row) + 0.5) * v.cell;
        if (px < 0 || px > s.w || py < s.top || py > s.h - s.bottom) animate(clampView({ cell: v.cell, x: v.x + s.w / 2 - px, y: v.y + s.h / 2 - py }, s));
      }}
      onClickCapture={(e) => {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      {laid > 0 && (
        <>
          <div
            className="mapview__layer"
            style={{ '--map': `${laid * MAP_SIZE}px`, transform: `translate3d(${x}px, ${y}px, 0) scale(${cell / laid})` } as CSSProperties}
          >
            {children}
            {order?.to && (
              <svg className={`orderarrow orderarrow--${tone ?? 'none'}`} viewBox="0 0 800 800" aria-hidden="true">
                <defs>
                  <marker id="orderhead" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto-start-reverse">
                    <path d="M0 0 L10 5 L0 10 z" fill="context-stroke" />
                  </marker>
                </defs>
                <path d={`M${center(order.from).x} ${center(order.from).y} L${center(order.to).x} ${center(order.to).y}`} markerEnd="url(#orderhead)" />
              </svg>
            )}
          </div>
          {Array.from({ length: MAP_SIZE }, (_, i) => (
            <span
              key={`c${i}`}
              className="coord"
              style={{
                transform: `translate(${x + (screenX(flip, i) + 0.5) * cell}px, ${Math.min(floor - 9, y + cell * MAP_SIZE + 11)}px) translate(-50%, -50%)`,
              }}
            >
              {'ABCDEFGH'[i]}
            </span>
          ))}
          {Array.from({ length: MAP_SIZE }, (_, i) => (
            <span
              key={`r${i}`}
              className="coord"
              style={{ transform: `translate(${Math.max(9, x - 11)}px, ${y + (screenY(flip, i) + 0.5) * cell}px) translate(-50%, -50%)` }}
            >
              {i + 1}
            </span>
          ))}
        </>
      )}
    </div>
  );
}
