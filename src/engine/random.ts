import { RULES } from '../data/rules';
import type { WeatherId } from './core';

/* Случайность партии: mulberry32, состояние хранится в GameState.rng, поэтому партия воспроизводима по сиду. */

export function nextRandom(state: { rng: number }): number {
  state.rng = (state.rng + 0x6d2b79f5) | 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function shuffle<T>(state: { rng: number }, list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(state) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function rollWeather(state: { rng: number }): WeatherId {
  let r = nextRandom(state);
  for (const w of RULES.weather) {
    if (r < w.chance) return w.id;
    r -= w.chance;
  }
  return 'clear';
}

export const WEATHER_NAMES: Record<WeatherId, string> = Object.fromEntries(RULES.weather.map((w) => [w.id, w.name])) as Record<
  WeatherId,
  string
>;

export const WEATHER_NOTES: Record<WeatherId, string> = {
  clear: 'Без ограничений.',
  cloudy: 'Радиус авиации −1.',
  rain: 'Налёты достают на роту меньше. Поле — грязь: технике нет +2, а каждая клетка поля — два шага.',
  fog: 'Радиус авиации −1. Обзор 1.',
};
