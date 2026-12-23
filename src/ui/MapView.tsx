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
  Камера: у карты своё место на экране, панели на неё не заходят.
  Двигается пальцем или мышью (с инерцией), масштаб — щипок, колесо, кнопка.
  Палец, начавший жест на своей роте, тянет приказ, а не карту.
*/

const MAX_CELL = 230;
/** Клетка, в которую ещё попадает палец: если вся карта влезает с такой, с неё и начинаем. */
const TOUCH_CELL = 40;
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
}

/** Просьба показать клетку; n отличает повторные просьбы. margin — запас вокруг, в клетках. */
export interface Focus {
  key?: string;
  /** Взять в кадр все эти клетки, меняя и масштаб; пустой список — всю карту. Когда просьба снята, камера возвращается. */
  keys?: string[];
  /** С keys: двигать камеру, только если какой-то из этих клеток сейчас не видно. */
  hiddenOnly?: boolean;
  n: number;
  margin?: number;
}

export type Anchor = 'center' | 'end';
export type DragTone = 'move' | 'attack' | 'fire' | 'air' | 'patrol';

export interface MapViewProps {
  children: ReactNode;
  focus?: Focus | null;
  /** Какую часть карты показать в начале, если вся не влезает: середину или низ. */
  anchor?: Anchor;
  /** Палец потянул с этой клетки (точка — где он лёг): true — там есть кому приказать, карта не едет. */
  onOrderStart?: (key: string, x: number, y: number) => boolean;
  /** Чем станет приказ, если отпустить палец на клетке; null — ничем. */
  orderTone?: (key: string) => DragTone | null;
  onOrderMove?: (x: number, y: number) => void;
  /** Палец отпустили: клетка (null — мимо поля) и точка экрана; без точки — жест сорвался. */
  onOrder?: (key: string | null, point: { x: number; y: number } | null) => void;
}

const fitCell = (s: Screen) => Math.max(20, Math.min(s.w - 14, s.h - 14) / MAP_SIZE);
const isWhole = (v: View, s: Screen) => v.cell <= fitCell(s) * 1.02;

function clampView(v: View, s: Screen): View {
  const cell = Math.min(MAX_CELL, Math.max(Math.min(fitCell(s), MAX_CELL), v.cell));
  const size = cell * MAP_SIZE;
  const m = cell * 0.5;
  const axis = (pos: number, to: number) => {
    const mid = (to - size) / 2;
    // Поле помещается целиком — стоит посередине и никуда не ездит.
    if (mid >= 0) return mid;
    return Math.min(Math.max(m, mid), Math.max(Math.min(to - size - m, mid), pos));
  };
  return { cell, x: axis(v.x, s.w), y: axis(v.y, s.h) };
}

function framed(cell: number, s: Screen, anchor: Anchor): View {
  const size = cell * MAP_SIZE;
  const y = anchor === 'end' && size > s.h ? s.h - size - cell * 0.15 : (s.h - size) / 2;
  return clampView({ cell, x: (s.w - size) / 2, y }, s);
}

function startCell(s: Screen): number {
  const fit = fitCell(s);
  if (fit >= TOUCH_CELL) return fit;
  return Math.max(fit, Math.min(MAX_START_CELL, Math.max(MIN_START_CELL, Math.min(s.w, s.h) / START_CELLS)));
}

/** Вид, в котором помещаются все эти клетки. */
function frameOf(keys: string[], s: Screen, flip: boolean): View {
  const all = keys.length === 0;
  const cols = all ? [0, MAP_SIZE - 1] : keys.map((k) => screenX(flip, keyToCoord(k).col));
  const rows = all ? [0, MAP_SIZE - 1] : keys.map((k) => screenY(flip, keyToCoord(k).row));
  const pad = all ? 0.25 : 1;
  const [x0, x1] = [Math.min(...cols) - pad, Math.max(...cols) + 1 + pad];
  const [y0, y1] = [Math.min(...rows) - pad, Math.max(...rows) + 1 + pad];
  const cell = Math.max(fitCell(s), Math.min(MAX_START_CELL, s.w / (x1 - x0), s.h / (y1 - y0)));
  const size = cell * MAP_SIZE;
  const axis = (to: number, a: number, b: number) => {
    if (size <= to) return (to - size) / 2;
    return Math.min(cell * 0.4, Math.max(to - size - cell * 0.4, to / 2 - ((a + b) / 2) * cell));
  };
  return { cell, x: axis(s.w, x0, x1), y: axis(s.h, y0, y1) };
}

export function MapView({ children, focus, anchor = 'center', onOrderStart, orderTone, onOrderMove, onOrder }: MapViewProps) {
  const flip = useContext(Flipped);
  const ref = useRef<HTMLDivElement>(null);
  const [view, setViewState] = useState<View>({ cell: 0, x: 0, y: 0 });
  /** Размер клетки, под который свёрстана карта; во время жеста разница — масштабом, после — пересвёрстываем, чтобы не мылило. */
  const [laid, setLaid] = useState(0);
  const [anim, setAnim] = useState(false);
  const [moving, setMoving] = useState(false);
  const [order, setOrder] = useState<{ from: string; to: string | null } | null>(null);
  const screen = useRef<Screen>({ w: 0, h: 0 });
  const viewRef = useRef(view);
  const touched = useRef(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{
    x: number;
    y: number;
    mode: 'wait' | 'pan' | 'pinch' | 'order';
    dist: number;
    vx: number;
    vy: number;
    t: number;
    from?: string;
  } | null>(null);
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

  // Размер экрана (поворот телефона, окно): до первого касания — стартовый вид, потом сохраняем середину.
  useLayoutEffect(() => {
    const el = ref.current!;
    const place = () => {
      const old = screen.current;
      const r = el.getBoundingClientRect();
      const s: Screen = { w: r.width, h: r.height };
      if (s.w === 0 || s.h === 0 || (old.w === s.w && old.h === s.h)) return;
      screen.current = s;
      const v = viewRef.current;
      let next: View;
      if (!touched.current || v.cell === 0 || isWhole(v, old)) next = framed(startCell(s), s, anchor);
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

  // Экран перешёл к другой стороне — показать её край карты.
  const firstAnchor = useRef(true);
  useEffect(() => {
    if (firstAnchor.current) {
      firstAnchor.current = false;
      return;
    }
    animate(framed(startCell(screen.current), screen.current, anchor));
  }, [anchor, animate]);

  // Показать клетку: сдвинуть карту ровно настолько, чтобы её было видно.
  const beforeFrame = useRef<View | null>(null);
  useEffect(() => {
    if (pointers.current.size > 0) return;
    if (focus?.keys) {
      const s = screen.current;
      const v = viewRef.current;
      const inside = (pos: number, i: number, to: number) => pos + (i + 0.2) * v.cell >= 0 && pos + (i + 0.8) * v.cell <= to;
      const seen = (k: string) => {
        const c = keyToCoord(k);
        return inside(v.x, screenX(flip, c.col), s.w) && inside(v.y, screenY(flip, c.row), s.h);
      };
      if (focus.hiddenOnly && focus.keys.every(seen)) return;
      beforeFrame.current ??= v;
      touched.current = true;
      animate(frameOf(focus.keys, s, flip));
      return;
    }
    const back = beforeFrame.current;
    beforeFrame.current = null;
    if (back) animate(clampView(back, screen.current));
    if (!focus?.key) return;
    const s = screen.current;
    const v = viewRef.current;
    if (isWhole(v, s)) return;
    const { col, row } = keyToCoord(focus.key);
    const m = (focus.margin ?? 0.3) * v.cell;
    const axis = (pos: number, i: number, to: number) => {
      const a = pos + i * v.cell - m;
      const b = pos + (i + 1) * v.cell + m;
      if (b - a > to) return pos + to / 2 - (a + b) / 2;
      return a < 0 ? pos - a : b > to ? pos + to - b : pos;
    };
    const x = axis(v.x, screenX(flip, col), s.w);
    const y = axis(v.y, screenY(flip, row), s.h);
    if (Math.abs(x - v.x) < 1 && Math.abs(y - v.y) < 1) return;
    animate(clampView({ cell: v.cell, x, y }, s));
  }, [focus, animate, flip]);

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
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
      settle(160);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt, settle]);

  useEffect(
    () => () => {
      clearTimeout(settleTimer.current);
      cancelAnimationFrame(glide.current);
    },
    [],
  );

  function keyAt(clientX: number, clientY: number): string | null {
    const r = ref.current!.getBoundingClientRect();
    // Приближенная карта продолжается за своим окном — там уже не поле, а панели.
    if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return null;
    const v = viewRef.current;
    // Поворот на 180° обратен сам себе, поэтому те же функции переводят экран в клетку.
    const col = screenX(flip, Math.floor((clientX - r.left - v.x) / v.cell));
    const row = screenY(flip, Math.floor((clientY - r.top - v.y) / v.cell));
    return col >= 0 && col < MAP_SIZE && row >= 0 && row < MAP_SIZE ? coordToKey({ col, row }) : null;
  }

  function onPointerDown(e: ReactPointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    cancelAnimationFrame(glide.current);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length > 1) {
      if (gesture.current?.mode === 'order') onOrder?.(null, null);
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
      if (from && onOrderStart?.(from, g.x, g.y)) {
        g.mode = 'order';
        g.from = from;
      } else {
        g.mode = 'pan';
        touched.current = true;
        setAnim(false);
        setMoving(true);
      }
    }
    if (g.mode === 'order') {
      const to = keyAt(e.clientX, e.clientY);
      const next = to === g.from ? null : to;
      setOrder((o) => (o && o.to === next ? o : { from: g.from!, to: next }));
      onOrderMove?.(e.clientX, e.clientY);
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
      setOrder(null);
      if (e.type === 'pointerup') onOrder?.(keyAt(e.clientX, e.clientY), { x: e.clientX, y: e.clientY });
      else onOrder?.(null, null);
    }
    if (g.mode === 'pan' && e.type === 'pointerup' && e.timeStamp - g.t < 60 && Math.hypot(g.vx, g.vy) > 0.15) startGlide(g.vx, g.vy);
    if (g.mode === 'pan' || g.mode === 'pinch') settle(0);
    // Нажатие сразу после жеста гасим один раз.
    setTimeout(() => (swallowClick.current = false), 0);
  }

  const { cell, x, y } = view;
  const s = screen.current;
  // Буквы — всегда по верхнему краю: внизу стоят свои роты.
  const lettersAt = Math.max(9, y - 11);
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
        if (px < 0 || px > s.w || py < 0 || py > s.h) animate(clampView({ cell: v.cell, x: v.x + s.w / 2 - px, y: v.y + s.h / 2 - py }, s));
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
                transform: `translate(${x + (screenX(flip, i) + 0.5) * cell}px, ${lettersAt}px) translate(-50%, -50%)`,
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
          {!isWhole(view, s) && (
            <button
              type="button"
              className="iconbtn mapview__fit"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => animate(framed(fitCell(s), s, anchor))}
              aria-label="Вся карта"
              title="Вся карта"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
              </svg>
            </button>
          )}
        </>
      )}
    </div>
  );
}
