import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';

/*
  Окно карты, как в стратегиях под сенсор: карта заполняет отведённое место,
  двигается пальцем или мышью, масштабируется щипком, колесом и кнопками.
  Масштаб 1 — карта целиком вписана в окно; стартовый масштаб закрывает пустые поля по бокам.
*/

const MAX_ZOOM = 3;
/** Больше этого стартовый масштаб не поднимаем: иначе в окне остаётся слишком малая часть карты. */
const MAX_COVER = 1.6;
/** Сдвиг пальца, после которого жест считается перетаскиванием, а не нажатием на клетку. */
const DRAG_PX = 8;

interface View {
  z: number;
  x: number;
  y: number;
}

interface Box {
  w: number;
  h: number;
}

function clampView(v: View, box: Box): View {
  const base = Math.min(box.w, box.h);
  const z = Math.min(MAX_ZOOM, Math.max(1, v.z));
  const size = base * z;
  const fit = (pos: number, room: number) => (size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, pos)));
  return { z, x: fit(v.x, box.w), y: fit(v.y, box.h) };
}

function coverZoom(box: Box): number {
  const base = Math.min(box.w, box.h);
  if (base <= 0) return 1;
  const z = Math.min(MAX_COVER, Math.max(box.w, box.h) / base);
  return z < 1.06 ? 1 : z;
}

/** Карта по центру окна; если по высоте не влезает — прижата к своему краю (anchor). */
function centered(z: number, box: Box, anchor: Anchor = 'center'): View {
  const size = Math.min(box.w, box.h) * z;
  const y = anchor === 'end' ? box.h - size : anchor === 'start' ? 0 : (box.h - size) / 2;
  return clampView({ z, x: (box.w - size) / 2, y }, box);
}

/** Какой край карты показывать, когда она не влезает по высоте: свой тыл внизу (end), вверху (start) или середину. */
export type Anchor = 'start' | 'center' | 'end';

export function MapView({ children, focus, anchor = 'center' }: { children: ReactNode; focus?: string | null; anchor?: Anchor }) {
  const ref = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box>({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ z: 1, x: 0, y: 0 });
  const [moving, setMoving] = useState(false);
  /** Игрок сам менял масштаб — при смене размеров окна его не сбрасываем. */
  const manual = useRef(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ startX: number; startY: number; dragging: boolean; dist: number } | null>(null);
  const swallowClick = useRef(false);
  const boxRef = useRef(box);
  boxRef.current = box;

  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => {
      const next = { w: el.clientWidth, h: el.clientHeight };
      setBox((prev) => (prev.w === next.w && prev.h === next.h ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Новые размеры окна: стартовый масштаб, пока игрок не трогал карту; иначе — только вернуть её в границы.
  useLayoutEffect(() => {
    if (box.w === 0 || box.h === 0) return;
    setView((v) => (manual.current ? clampView(v, box) : centered(coverZoom(box), box, anchor)));
  }, [box, anchor]);

  const zoomAt = useCallback((factor: number, cx: number, cy: number) => {
    manual.current = true;
    setView((v) => {
      const b = boxRef.current;
      const z = Math.min(MAX_ZOOM, Math.max(1, v.z * factor));
      const k = z / v.z;
      return clampView({ z, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }, b);
    });
  }, []);

  // Колесо мыши — масштаб вокруг курсора (слушатель не пассивный, чтобы страница не прокручивалась).
  useEffect(() => {
    const el = ref.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  // Событие за пределами окна (ход бота, удар) — подвинуть карту так, чтобы клетка была видна.
  useEffect(() => {
    if (!focus || !layer.current || !ref.current || pointers.current.size > 0) return;
    const tile = layer.current.querySelector<HTMLElement>(`.tile[aria-label^="${focus},"]`);
    if (!tile) return;
    const vr = ref.current.getBoundingClientRect();
    const tr = tile.getBoundingClientRect();
    if (tr.left >= vr.left && tr.right <= vr.right && tr.top >= vr.top && tr.bottom <= vr.bottom) return;
    setView((v) =>
      clampView(
        { z: v.z, x: v.x + (vr.left + vr.width / 2 - (tr.left + tr.width / 2)), y: v.y + (vr.top + vr.height / 2 - (tr.top + tr.height / 2)) },
        boxRef.current,
      ),
    );
  }, [focus]);

  function onPointerDown(e: ReactPointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    gesture.current = {
      startX: e.clientX,
      startY: e.clientY,
      dragging: pts.length > 1,
      dist: pts.length > 1 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0,
    };
    if (pts.length > 1) setMoving(true);
  }

  function onPointerMove(e: ReactPointerEvent) {
    const prev = pointers.current.get(e.pointerId);
    const g = gesture.current;
    if (!prev || !g) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    const r = ref.current!.getBoundingClientRect();

    if (pts.length >= 2) {
      // Щипок: масштаб вокруг середины между пальцами.
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (g.dist > 0 && dist > 0) zoomAt(dist / g.dist, (pts[0].x + pts[1].x) / 2 - r.left, (pts[0].y + pts[1].y) / 2 - r.top);
      g.dist = dist;
      return;
    }

    if (!g.dragging) {
      if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < DRAG_PX) return;
      g.dragging = true;
      setMoving(true);
      ref.current!.setPointerCapture(e.pointerId);
    }
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    setView((v) => clampView({ z: v.z, x: v.x + dx, y: v.y + dy }, boxRef.current));
  }

  function onPointerEnd(e: ReactPointerEvent) {
    if (!pointers.current.delete(e.pointerId)) return;
    const g = gesture.current;
    if (g?.dragging) swallowClick.current = true;
    if (pointers.current.size === 0) {
      gesture.current = null;
      setMoving(false);
      // Нажатие после жеста гасим один раз; если его не было — флаг сам сбросится.
      setTimeout(() => (swallowClick.current = false), 0);
    } else if (g) {
      // Один палец остался после щипка — продолжаем как перетаскивание.
      const rest = [...pointers.current.values()][0];
      g.startX = rest.x;
      g.startY = rest.y;
      g.dist = 0;
    }
  }

  const cover = coverZoom(box);
  const base = Math.min(box.w, box.h);
  const whole = view.z <= 1.001;
  const canPan = base * view.z > box.w + 1 || base * view.z > box.h + 1;
  const step = (factor: number) => zoomAt(factor, box.w / 2, box.h / 2);
  const reset = () => {
    // «Вся карта» ↔ «во всё окно»: кнопка возвращает к виду, которого сейчас нет.
    manual.current = true;
    setView(centered(whole && cover > 1 ? cover : 1, box, anchor));
  };

  return (
    <div
      ref={ref}
      className={`mapview${moving ? ' is-moving' : ''}${canPan ? ' can-pan' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onClickCapture={(e) => {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      <div
        ref={layer}
        className="mapview__layer"
        style={{ '--map': `${base}px`, transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.z})` } as CSSProperties}
      >
        {base > 0 && children}
      </div>
      <div className="mapview__zoom" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" onClick={() => step(1.35)} disabled={view.z >= MAX_ZOOM - 0.001} aria-label="Приблизить карту" title="Приблизить">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
        <button type="button" onClick={() => step(1 / 1.35)} disabled={whole} aria-label="Отдалить карту" title="Отдалить">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 12h14" />
          </svg>
        </button>
        {(cover > 1 || !whole) && (
          <button type="button" onClick={reset} aria-label={whole ? 'Карта во всё окно' : 'Показать всю карту'} title={whole ? 'Во всё окно' : 'Вся карта'}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {whole ? <path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" /> : <path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5" />}
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
