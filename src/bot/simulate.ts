import { botAction } from './bot';
import { applyAction, newGame, objectiveStatus, timeOf, type GameState } from '../engine/game';
import type { Side } from '../engine/types';

/* Партии бот против бота без UI (11.4): главный инструмент балансировки. */

export interface GameResult {
  seed: number;
  winner: Side | null;
  reason: string;
  days: number;
  lost: Record<Side, number>;
  cauldron: number;
  /** Сутки, когда Атакующий впервые держал нужную часть города; null — не взял. */
  cityDay: number | null;
  actions: number;
  error?: string;
}

export interface SimOptions {
  seed: number;
  days?: number | null;
  setup?: boolean;
  /** Предохранитель от зацикливания: действий за один ход. */
  maxActionsPerTurn?: number;
}

export function playGame(options: SimOptions): GameResult {
  let state: GameState = newGame({ seed: options.seed, days: options.days, setup: options.setup ?? true });
  const limit = options.maxActionsPerTurn ?? 250;
  let actions = 0;
  let perTurn = 0;
  let turn = state.turn;
  let cityDay: number | null = null;
  try {
    while (!state.winner) {
      if (state.turn !== turn) {
        turn = state.turn;
        perTurn = 0;
      }
      const action = perTurn >= limit && !state.pending && state.phase === 'play' ? ({ type: 'endTurn' } as const) : botAction(state);
      state = applyAction(state, action);
      actions += 1;
      perTurn += 1;
      if (cityDay === null && state.phase === 'play') {
        const o = objectiveStatus(state);
        if (o.city >= o.cityNeed) cityDay = timeOf(state).day;
      }
      if (state.days === null && state.round > 300) break;
    }
  } catch (e) {
    return result(state, options.seed, cityDay, actions, (e as Error).message);
  }
  return result(state, options.seed, cityDay, actions);
}

function result(state: GameState, seed: number, cityDay: number | null, actions: number, error?: string): GameResult {
  return {
    seed,
    winner: state.winner?.side ?? null,
    reason: state.winner?.reason ?? (error ? 'ошибка' : 'не закончена'),
    days: timeOf({ round: Math.max(1, state.round - (state.winner && state.active === 'defender' ? 0 : 0)) }).day,
    lost: { ...state.stats.lost },
    cauldron: state.stats.cauldron,
    cityDay,
    actions,
    error,
  };
}

export function summarize(results: GameResult[]): string {
  const n = results.length;
  const pct = (x: number) => `${((100 * x) / Math.max(1, n)).toFixed(1)}%`;
  const avg = (f: (r: GameResult) => number, list = results) => (list.reduce((s, r) => s + f(r), 0) / Math.max(1, list.length)).toFixed(1);
  const wins = (side: Side) => results.filter((r) => r.winner === side).length;
  const reasons = new Map<string, number>();
  for (const r of results) {
    const key = r.winner ? `${r.winner === 'attacker' ? 'Атакующий' : 'Оборона'}: ${r.reason}` : r.reason;
    reasons.set(key, (reasons.get(key) ?? 0) + 1);
  }
  const cityTaken = results.filter((r) => r.cityDay !== null);
  const errors = results.filter((r) => r.error);
  const lines = [
    `Партий: ${n}`,
    `Победы Атакующего: ${wins('attacker')} (${pct(wins('attacker'))}) · цель 45–55%`,
    `Победы Обороны:    ${wins('defender')} (${pct(wins('defender'))})`,
    `Средняя длина: ${avg((r) => r.days)} суток · цель 9–13`,
    `Причины:`,
    ...[...reasons].sort((a, b) => b[1] - a[1]).map(([k, v]) => `  ${k} — ${v} (${pct(v)})`),
    `Средние потери: Атакующий ${avg((r) => r.lost.attacker)}, Оборона ${avg((r) => r.lost.defender)}`,
    `Партии с котлом: ${results.filter((r) => r.cauldron > 0).length} (${pct(results.filter((r) => r.cauldron > 0).length)}) · цель ≥ 33%`,
    `Город взят: в ${cityTaken.length} (${pct(cityTaken.length)}), в среднем на сутки ${cityTaken.length ? avg((r) => r.cityDay!, cityTaken) : '—'} · цель не раньше 6-х`,
    `Действий за партию в среднем: ${avg((r) => r.actions)}`,
    `Ошибок: ${errors.length}`,
    ...errors.slice(0, 5).map((r) => `  сид ${r.seed}: ${r.error}`),
  ];
  return lines.join('\n');
}
