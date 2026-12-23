import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';

/** Что видно под пальцем, пока карту несут. */
export interface CardFace {
  title: string;
  art: string | null;
  category: string;
}

/** Откуда взяли карту: из руки или из открытой панели. */
export type DragSource = 'hand' | 'panel';

export interface CardDragHandlers {
  onLift: (id: string, source: DragSource) => void;
  /** Палец сейчас в этой точке экрана. */
  onMove: (id: string, x: number, y: number) => void;
  /** Карту отпустили; null — жест сорвался. */
  onDrop: (id: string, point: { x: number; y: number } | null, source: DragSource) => void;
}

/** Сдвиг, после которого нажатие становится перетаскиванием. */
const LIFT_PX = 8;

/**
  Перетаскивание карт. Следит за пальцем на всём экране, а не на самой карте:
  быстрый рывок мышью не теряет карту, а рука может перерисоваться по дороге.
*/
export function useCardDrag(handlers: CardDragHandlers): { drag: CardDrag; ghost: ReactNode } {
  const live = useRef(handlers);
  live.current = handlers;
  const swallow = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  const [ghost, setGhost] = useState<(CardFace & { x: number; y: number }) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const drag: CardDrag = {
    moved: () => swallow.current,
    grip: (id, face, source = 'hand') => ({
      onPointerDown: (e) => {
        if ((e.pointerType === 'mouse' && e.button !== 0) || !e.isPrimary) return;
        stop.current?.();
        const { pointerId, clientX, clientY } = e;
        let on = false;
        const end = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          window.removeEventListener('pointercancel', cancel);
          stop.current = null;
          setGhost(null);
        };
        const move = (ev: PointerEvent) => {
          if (ev.pointerId !== pointerId) return;
          if (!on) {
            if (Math.hypot(ev.clientX - clientX, ev.clientY - clientY) < LIFT_PX) return;
            on = true;
            live.current.onLift(id, source);
          }
          setGhost({ ...face, x: ev.clientX, y: ev.clientY });
          live.current.onMove(id, ev.clientX, ev.clientY);
        };
        const up = (ev: PointerEvent) => {
          if (ev.pointerId !== pointerId) return;
          end();
          if (!on) return;
          // Нажатие, которое браузер пришлёт следом, — не выбор карты.
          swallow.current = true;
          setTimeout(() => (swallow.current = false), 0);
          live.current.onDrop(id, { x: ev.clientX, y: ev.clientY }, source);
        };
        const cancel = (ev: PointerEvent) => {
          if (ev.pointerId !== pointerId) return;
          end();
          if (on) live.current.onDrop(id, null, source);
        };
        stop.current = end;
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', cancel);
      },
    }),
  };

  return {
    drag,
    ghost: ghost && (
      <span
        className={`hcard hcard--ghost hcard--${ghost.category}`}
        style={{ left: ghost.x, top: ghost.y, ...(ghost.art ? { backgroundImage: `url(${ghost.art})` } : {}) }}
        aria-hidden="true"
      >
        <span className="hcard__foot">
          <span className="hcard__title">{ghost.title}</span>
        </span>
      </span>
    ),
  };
}

export interface CardDrag {
  /** Только что закончили перетаскивание: пришедшее следом нажатие не считать. */
  moved: () => boolean;
  /** Обработчики для элемента, за который берут карту. */
  grip: (id: string, face: CardFace, source?: DragSource) => { onPointerDown: (e: ReactPointerEvent) => void };
}
