import { useSyncExternalStore } from 'react';

/*
  Раскладка боя. Карта и приказы никогда не лежат друг на друге:
  на широком экране приказы справа от карты, на высоком — под ней.
*/
export interface Layout {
  /** Блок приказов под картой, а не справа. */
  stack: boolean;
  /** Рука и панель приказов вместе не помещаются и сменяют друг друга. */
  compact: boolean;
  /** Телефон боком: каждая строка на счету. */
  low: boolean;
  /** Есть место для сводки: советы и журнал видны, пока ничего не выбрано. */
  brief: boolean;
  /** Классы для .shell. */
  className: string;
}

const make = (stack: boolean, compact: boolean, low: boolean): Layout => ({
  stack,
  compact,
  low,
  brief: !(stack && compact) && !low,
  className: `${stack ? 'is-stack' : 'is-side'}${compact ? ' is-compact' : ''}${low ? ' is-low' : ''}`,
});
const SIDE = make(false, false, false);
const SIDE_COMPACT = make(false, true, false);
const SIDE_LOW = make(false, true, true);
const STACK = make(true, false, false);
const STACK_COMPACT = make(true, true, false);

function read(): Layout {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w <= h) return w < 700 ? STACK_COMPACT : STACK;
  return h <= 560 ? SIDE_LOW : h < 900 ? SIDE_COMPACT : SIDE;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}

export const useLayout = (): Layout => useSyncExternalStore(subscribe, read);
