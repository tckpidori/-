import { timeOf, type GameState } from '../engine/game';
import { parseSave, serializeGame } from '../engine/save';
import type { Bots } from './StartMenu';

const AUTOSAVE_KEY = 'liniya-fronta:autosave';

export interface SaveMeta {
  bots: Bots;
}

export interface LoadedGame {
  state: GameState;
  bots: Bots;
  savedAt: string;
}

function botsOf(meta: unknown): Bots {
  const m = meta as Partial<SaveMeta> | null;
  const b = m?.bots;
  if (b && typeof b.attacker === 'boolean' && typeof b.defender === 'boolean') return { attacker: b.attacker, defender: b.defender };
  return { attacker: false, defender: false };
}

export function loadText(text: string): LoadedGame {
  const file = parseSave(text);
  return { state: file.state, bots: botsOf(file.meta), savedAt: file.savedAt };
}

/** Автосейв: молча пропускаем, если хранилище недоступно или переполнено. */
export function writeAutosave(state: GameState, bots: Bots) {
  try {
    localStorage.setItem(AUTOSAVE_KEY, serializeGame<SaveMeta>(state, { bots }));
  } catch {
    /* приватный режим или нет места — игра идёт без автосейва */
  }
}

export function readAutosave(): LoadedGame | null {
  try {
    const text = localStorage.getItem(AUTOSAVE_KEY);
    if (!text) return null;
    const loaded = loadText(text);
    return loaded.state.winner ? null : loaded;
  } catch {
    clearAutosave();
    return null;
  }
}

export function clearAutosave() {
  try {
    localStorage.removeItem(AUTOSAVE_KEY);
  } catch {
    /* нечего чистить */
  }
}

/** Скачать партию файлом JSON. */
export function downloadSave(state: GameState, bots: Bots) {
  const blob = new Blob([serializeGame<SaveMeta>(state, { bots })], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const day = state.phase === 'play' || state.phase === 'over' ? timeOf(state).day : 0;
  a.href = url;
  a.download = `liniya-fronta_sid-${state.seed}_sutki-${day}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const HINTS_KEY = 'liniya-fronta:hints';

export function readHintsOn(): boolean {
  try {
    return localStorage.getItem(HINTS_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function writeHintsOn(on: boolean) {
  try {
    localStorage.setItem(HINTS_KEY, on ? 'on' : 'off');
  } catch {
    /* не запомним — не страшно */
  }
}
