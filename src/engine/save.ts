import { SCENARIOS } from '../data/scenarios/standard';
import type { GameState } from './core';
import { getLegalActions } from './legal';
import { getPlayerView } from './vision';

/** Метка формата: по ней отличаем сохранение игры от любого другого JSON. */
export const SAVE_FORMAT = 'liniya-fronta';
export const SAVE_VERSION = 1;

/** Файл сохранения: полное состояние партии и данные интерфейса (кто бот и т.п.). */
export interface SaveFile<Meta = unknown> {
  format: typeof SAVE_FORMAT;
  version: number;
  savedAt: string;
  meta: Meta;
  state: GameState;
}

export function serializeGame<Meta>(state: GameState, meta: Meta, savedAt = new Date()): string {
  const file: SaveFile<Meta> = { format: SAVE_FORMAT, version: SAVE_VERSION, savedAt: savedAt.toISOString(), meta, state };
  return JSON.stringify(file);
}

const SIDES = ['attacker', 'defender'];
const PHASES = ['setup', 'prep', 'play', 'over'];

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** Партии прежних версий: патруль над целым рядом или колонной становится зоной с центром на этой линии. */
export function upgradeState(state: GameState) {
  for (const u of state.units) {
    const old = u.patrol as unknown as { at?: string; axis?: string; index?: number } | null | undefined;
    if (!old || old.at) continue;
    const index = old.index ?? 3;
    u.patrol = { at: old.axis === 'row' ? `D${index + 1}` : `${'ABCDEFGH'[index]}4` };
  }
}

/**
  Читает сохранение. Ошибки — понятным текстом: «не JSON», «не наш файл», «из новой версии», «повреждено».
  Метаданные интерфейса не проверяются: это делает вызывающий.
*/
export function parseSave(text: string): SaveFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Файл не читается: это не JSON');
  }
  if (!isObject(data) || data.format !== SAVE_FORMAT) throw new Error('Это не сохранение «Линии фронта»');
  if (typeof data.version !== 'number' || data.version < 1) throw new Error('Сохранение повреждено: нет версии');
  if (data.version > SAVE_VERSION) throw new Error('Сохранение сделано более новой версией игры');

  const s = data.state;
  const broken = (what: string) => new Error(`Сохранение повреждено: ${what}`);
  if (!isObject(s)) throw broken('нет состояния партии');
  if (typeof s.scenario !== 'string' || !SCENARIOS[s.scenario]) throw broken('неизвестный сценарий');
  if (!PHASES.includes(s.phase as string)) throw broken('неизвестная фаза');
  if (!SIDES.includes(s.active as string)) throw broken('неизвестная сторона хода');
  if (!isObject(s.map) || !Array.isArray(s.map.tiles) || s.map.tiles.length !== 64) throw broken('карта не 8×8');
  if (!Array.isArray(s.units) || !Array.isArray(s.log)) throw broken('нет юнитов или журнала');
  for (const key of ['sides', 'cards', 'morale', 'effects', 'stats']) {
    if (!isObject(s[key])) throw broken(`нет поля ${key}`);
  }
  for (const key of ['seed', 'rng', 'round', 'turn', 'nextUnit', 'nextCard']) {
    if (typeof s[key] !== 'number') throw broken(`нет числа ${key}`);
  }

  // Последняя проверка — движок должен суметь показать партию и перечислить ходы.
  const state = s as unknown as GameState;
  try {
    upgradeState(state);
    getPlayerView(state, 'attacker');
    getPlayerView(state, 'defender');
    if (!state.winner) getLegalActions(state, state.pending ? (state.active === 'attacker' ? 'defender' : 'attacker') : state.active);
  } catch (e) {
    throw broken((e as Error).message);
  }
  return { format: SAVE_FORMAT, version: data.version, savedAt: String(data.savedAt ?? ''), meta: data.meta, state };
}
