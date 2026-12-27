import { upgradeState } from '../engine/save';
import { MORALE_RATE } from './battle';
import type { Operation } from './operation';

const KEY = 'liniya-fronta:operation';

export function writeOperation(op: Operation) {
  try {
    localStorage.setItem(KEY, JSON.stringify(op));
  } catch {
    /* хранилище закрыто или переполнено — играем без сохранения */
  }
}

export function readOperation(): Operation | null {
  try {
    const op = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Operation | null;
    if (!op || op.v !== 2 || !Array.isArray(op.divisions) || op.phase === 'over') return null;
    if (op.battle) {
      upgradeState(op.battle.state);
      // Бой, начатый до смены правил о духе, доигрывается уже по новым.
      if (op.battle.state.custom) op.battle.state.custom.unitsPerMoralePoint = { ...MORALE_RATE };
    }
    return op;
  } catch {
    return null;
  }
}

export function clearOperation() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* нечего чистить */
  }
}
