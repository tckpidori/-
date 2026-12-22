import { createContext } from 'react';
import { MAP_SIZE } from '../engine/map';

/**
  Каким краем карта повёрнута к игроку. Обычно внизу Атакующий (ряд 1);
  в боях операции внизу всегда человек, и за Оборону карта разворачивается.
*/
export const Flipped = createContext(false);

/** Клетка движка → место на экране от левого верхнего угла поля. */
export const screenX = (flip: boolean, col: number) => (flip ? MAP_SIZE - 1 - col : col);
export const screenY = (flip: boolean, row: number) => (flip ? row : MAP_SIZE - 1 - row);
